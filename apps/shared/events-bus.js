export const ACTIVE_GAME_ID_KEY = "citadelle-active-game-v1";
export const SPECTATOR_GAME_ID_KEY = "citadelle-spectator-game-v1";
export const MULTIPLAYER_PROFILE_KEY = "citadelle-multiplayer-profile-v1";
export const GAME_STORAGE_KEY = "citadelle-bank-game-v1";

const SESSION_PREFIX = "citadelle-multiplayer-session-v1:";
const SPECTATOR_CODE_PREFIX = "citadelle-spectator-code-v1:";

function scopedKey(baseKey, gameId = getActiveGameId()) {
  return gameId ? `${baseKey}:${gameId}` : baseKey;
}

export function getActiveGameId() {
  const requestedGameId = new URLSearchParams(location.search).get("game");
  if (requestedGameId) {
    localStorage.setItem(ACTIVE_GAME_ID_KEY, requestedGameId);
    return requestedGameId;
  }
  return localStorage.getItem(ACTIVE_GAME_ID_KEY);
}

export function getGameStorageKey(baseKey = GAME_STORAGE_KEY, gameId) {
  return scopedKey(baseKey, gameId);
}

export function setActiveGame(gameId) {
  if (gameId) localStorage.setItem(ACTIVE_GAME_ID_KEY, gameId);
  else localStorage.removeItem(ACTIVE_GAME_ID_KEY);
}

export function readGameState(gameId = getActiveGameId()) {
  const saved = localStorage.getItem(scopedKey(GAME_STORAGE_KEY, gameId));
  return saved ? JSON.parse(saved) : null;
}

export function writeGameState(game, { publish = false } = {}) {
  const gameId = game?.gameId || getActiveGameId();
  if (!game) {
    localStorage.removeItem(scopedKey(GAME_STORAGE_KEY, gameId));
    if (gameId) setActiveGame(null);
    return;
  }
  if (game.gameId) setActiveGame(game.gameId);
  localStorage.setItem(scopedKey(GAME_STORAGE_KEY, gameId), JSON.stringify(game));
  if (publish) eventsBus.publishGameState(game);
}

export function getScopedStorageKey(baseKey) {
  return scopedKey(baseKey);
}

export function saveMultiplayerSession(gameId, session) {
  localStorage.setItem(`${SESSION_PREFIX}${gameId}`, JSON.stringify(session));
}

export function getMultiplayerSession(gameId) {
  const saved = localStorage.getItem(`${SESSION_PREFIX}${gameId}`);
  return saved ? JSON.parse(saved) : null;
}

export function clearMultiplayerSession(gameId) {
  localStorage.removeItem(`${SESSION_PREFIX}${gameId}`);
  localStorage.removeItem(`${SPECTATOR_CODE_PREFIX}${gameId}`);
  if (localStorage.getItem(SPECTATOR_GAME_ID_KEY) === gameId) {
    localStorage.removeItem(SPECTATOR_GAME_ID_KEY);
  }
}

export function saveSpectatorCode(gameId, code) {
  localStorage.setItem(`${SPECTATOR_CODE_PREFIX}${gameId}`, code);
}

export function getSpectatorCode(gameId) {
  return localStorage.getItem(`${SPECTATOR_CODE_PREFIX}${gameId}`);
}

export function isSpectatorGame(gameId = getActiveGameId()) {
  return Boolean(gameId && localStorage.getItem(SPECTATOR_GAME_ID_KEY) === gameId);
}

class EventBusClient {
  constructor() {
    this.serverless = Boolean(
      window.CITADELLE_API_MODE === "polling" || (location.port !== "4173" && location.port !== "4174")
    );
    this.socket = null;
    this.connecting = null;
    this.keepAlive = false;
    this.reconnectDelay = 500;
    this.reconnectTimer = null;
    this.listeners = new Map();
    this.pending = new Map();
    this.gameContext = null;
    this.stateHandler = null;
    this.queuedState = null;
    this.flushScheduled = false;
    this.updateInFlight = false;
    this.pollTimer = null;
    this.lobbyPollTimer = null;
    this.lastRevision = 0;
    this.seenChatIds = new Set();
  }

  on(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(handler);
    return () => this.listeners.get(type)?.delete(handler);
  }

  dispatch(type, payload) {
    this.listeners.get(type)?.forEach((handler) => {
      try {
        handler(payload);
      } catch (error) {
        console.error(`EventsBus handler failed for ${type}:`, error);
      }
    });
    window.dispatchEvent(new CustomEvent(`citadelle:${type}`, { detail: payload }));
  }

  connect() {
    this.keepAlive = true;
    if (this.serverless) {
      if (!this.lobbyPollTimer) {
        this.dispatch("connection", { connected: true });
        this.lobbyPollTimer = setInterval(() => {
          this.requestServerless("lobby:list")
            .then((response) => this.dispatch("lobby:update", response))
            .catch((error) => this.dispatch("connection-error", { message: error.message }));
        }, 5000);
      }
      return Promise.resolve();
    }
    if (this.socket?.readyState === WebSocket.OPEN) return Promise.resolve();
    if (this.connecting) return this.connecting;

    this.connecting = new Promise((resolve, reject) => {
      const scheme = location.protocol === "https:" ? "wss:" : "ws:";
      const socket = new WebSocket(`${scheme}//${location.host}/events`);
      this.socket = socket;
      const timeout = setTimeout(() => {
        if (socket.readyState !== WebSocket.OPEN) {
          socket.close();
          reject(new Error("Le serveur multijoueur ne répond pas."));
        }
      }, 8000);
      socket.addEventListener(
        "open",
        () => {
          clearTimeout(timeout);
          this.reconnectDelay = 500;
          this.dispatch("connection", { connected: true });
          if (this.resumeOnOpen && this.gameContext) {
            this.resumeOnOpen = false;
            this.resumeContext();
          }
          resolve();
        },
        { once: true }
      );
      socket.addEventListener("message", (event) => this.receive(event.data));
      socket.addEventListener("close", () => {
        clearTimeout(timeout);
        this.socket = null;
        this.connecting = null;
        this.dispatch("connection", { connected: false });
        this.pending.forEach(({ reject: rejectPending, timer }) => {
          clearTimeout(timer);
          rejectPending(new Error("Connexion multijoueur interrompue."));
        });
        this.pending.clear();
        if (this.keepAlive) this.scheduleReconnect();
      });
      socket.addEventListener("error", () => {
        this.dispatch("connection-error", { message: "Impossible de joindre le serveur multijoueur." });
      });
    }).finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  scheduleReconnect() {
    if (this.reconnectTimer) return;
    const delay = this.reconnectDelay;
    this.reconnectDelay = Math.min(10000, this.reconnectDelay * 2);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.keepAlive) return;
      this.resumeOnOpen = Boolean(this.gameContext);
      this.connect().catch(() => {});
    }, delay);
  }

  async request(type, payload = {}, timeoutMs = 10000) {
    await this.connect();
    if (this.serverless) return this.requestServerless(type, payload);
    if (this.socket?.readyState !== WebSocket.OPEN)
      throw new Error("La connexion multijoueur n'est pas disponible.");
    const requestId = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error("Le serveur n'a pas répondu à temps."));
      }, timeoutMs);
      this.pending.set(requestId, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ type, payload, requestId }));
    });
  }

  async requestServerless(type, payload = {}) {
    const gameId = payload.gameId;
    const session = gameId ? getMultiplayerSession(gameId) : null;
    const headers = { "Content-Type": "application/json" };
    if (payload.token || session?.token) headers.Authorization = `Bearer ${payload.token || session.token}`;
    let url = "";
    let method = "GET";
    let body;

    switch (type) {
      case "lobby:list":
        url = "/api/rooms";
        break;
      case "session:get":
        url = "/api/session";
        break;
      case "lobby:create":
        url = "/api/rooms";
        method = "POST";
        body = payload;
        break;
      case "lobby:join":
        url = `/api/rooms/${encodeURIComponent(payload.code || payload.gameId)}/join`;
        method = "POST";
        body = { name: payload.name };
        break;
      case "room:get":
        url = `/api/rooms/${encodeURIComponent(gameId)}${headers.Authorization ? "" : `?code=${encodeURIComponent(payload.code || "")}`}`;
        break;
      case "room:configure":
        url = `/api/rooms/${encodeURIComponent(gameId)}`;
        method = "PATCH";
        body = { settings: payload.settings };
        break;
      case "room:start":
        url = `/api/rooms/${encodeURIComponent(gameId)}/start`;
        method = "POST";
        break;
      case "room:leave":
        url = `/api/rooms/${encodeURIComponent(gameId)}/leave`;
        method = "POST";
        break;
      case "game:resume":
      case "game:spectate": {
        const codeValue = payload.code || getSpectatorCode(gameId);
        const code = codeValue ? `?code=${encodeURIComponent(codeValue)}` : "";
        url = `/api/games/${encodeURIComponent(gameId)}${code}`;
        if (type === "game:spectate") headers.Authorization = "";
        break;
      }
      case "game:update":
        url = `/api/games/${encodeURIComponent(gameId)}`;
        method = "PATCH";
        headers["If-Match"] = String(payload.baseRevision);
        body = { state: payload.state, baseRevision: payload.baseRevision };
        break;
      case "game:chat":
        url = `/api/games/${encodeURIComponent(gameId)}/chat`;
        method = "POST";
        body = { text: payload.text };
        break;
      case "ping":
        return { time: Date.now() };
      default:
        throw new Error(`Opération non prise en charge : ${type}`);
    }

    if (!headers.Authorization) delete headers.Authorization;
    const response = await fetch(url, {
      method,
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
    });
    const result = await response.json().catch(() => ({}));
    if (response.status === 409 && type === "game:update") {
      return { gameId, state: result.state, revision: result.revision };
    }
    if (!response.ok) throw new Error(result.error || "Cette opération n'a pas abouti.");

    if (type === "game:resume") {
      result.role = "player";
      result.playerId = session?.playerId;
    } else if (type === "game:spectate") {
      result.role = "spectator";
      result.playerId = null;
    } else if (type === "game:chat" && result.message) {
      this.seenChatIds.add(result.message.id);
      this.dispatch("game:chat", { gameId, message: result.message });
    }
    return result;
  }

  async pollServerlessGame() {
    const context = this.gameContext;
    if (!this.serverless || !this.keepAlive || !context) return;
    try {
      const payload = await this.requestServerless(context.spectator ? "game:spectate" : "game:resume", {
        gameId: context.gameId,
        token: context.token,
      });
      if (payload.revision > this.lastRevision) {
        const existing = readGameState(context.gameId);
        if (existing && existing.activePlayer !== payload.state?.activePlayer) {
          const active = payload.state?.players?.[payload.state.activePlayer];
          if (active)
            this.notifyPlayer({
              gameId: context.gameId,
              playerId: active.id,
              message: `À toi de jouer, ${active.name}.`,
            });
        }
        this.lastRevision = payload.revision;
        this.acceptState({ gameId: context.gameId, revision: payload.revision, state: payload.state });
        this.dispatch("game:state", {
          gameId: context.gameId,
          revision: payload.revision,
          state: payload.state,
        });
      }
      (payload.chat || []).forEach((message) => {
        if (this.seenChatIds.has(message.id)) return;
        this.seenChatIds.add(message.id);
        this.dispatch("game:chat", { gameId: context.gameId, message });
      });
      if (payload.room?.status === "finished") {
        this.dispatch("game:finished", {
          gameId: context.gameId,
          reason: payload.room.finishReason,
          results: payload.room.results || [],
        });
      }
    } catch (error) {
      this.dispatch("connection-error", { message: error.message });
    }
  }

  receive(raw) {
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      this.dispatch("connection-error", { message: "Réponse du serveur multijoueur illisible." });
      return;
    }

    const payload = message.payload || {};
    if (message.type === "game:joined" && payload.state) {
      this.acceptState({ gameId: payload.room?.gameId, revision: payload.revision, state: payload.state });
    } else if (message.type === "game:state") {
      this.acceptState(payload);
    } else if (message.type === "game:conflict") {
      this.acceptState(payload);
      this.dispatch("state-conflict", payload);
    } else if (message.type === "game:update:accepted") {
      this.acceptRevision(payload);
    } else if (message.type === "game:notification") {
      this.notifyPlayer(payload);
    }

    const pending = message.requestId ? this.pending.get(message.requestId) : null;
    if (pending) {
      clearTimeout(pending.timer);
      this.pending.delete(message.requestId);
      if (message.type === "error")
        pending.reject(new Error(payload.message || "Cette opération n'a pas abouti."));
      else pending.resolve(payload);
    }
    this.dispatch(message.type, payload);
  }

  notifyPlayer(notification) {
    this.dispatch("notification", notification);
    if (!notification?.message || !document.body) return;
    let toast = document.querySelector("#multiplayer-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "multiplayer-toast";
      toast.className = "multiplayer-toast";
      toast.setAttribute("role", "status");
      toast.setAttribute("aria-live", "polite");
      document.body.append(toast);
    }
    toast.textContent = notification.message;
    toast.classList.add("is-visible");
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 4500);
    const session = this.gameContext && getMultiplayerSession(this.gameContext.gameId);
    if (
      document.hidden &&
      session?.playerId === notification.playerId &&
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      new Notification("CITADELLE · À toi de jouer", { body: notification.message });
    }
  }

  acceptState(payload) {
    if (!payload?.state || !payload.gameId) return;
    const existing = readGameState(payload.gameId);
    if (existing?.syncRevision > payload.revision) return;
    const state = { ...payload.state, gameId: payload.gameId, syncRevision: payload.revision };
    writeGameState(state);
    if (this.gameContext?.gameId === payload.gameId) this.stateHandler?.(state, payload);
  }

  acceptRevision(payload) {
    if (!payload?.gameId || !Number.isSafeInteger(payload.revision)) return;
    const state = readGameState(payload.gameId);
    if (!state || state.syncRevision >= payload.revision) return;
    state.syncRevision = payload.revision;
    writeGameState(state);
    if (this.gameContext?.gameId === payload.gameId) this.stateHandler?.(state, payload);
  }

  async attachGame(game, onState) {
    if (!game?.gameId) return null;
    const gameId = game.gameId;
    const spectator = isSpectatorGame(gameId);
    const session = spectator ? null : getMultiplayerSession(gameId);
    if (!spectator && !session?.token && !this.serverless) {
      this.dispatch("connection-error", {
        message: "La reprise de cette partie nécessite son jeton de session.",
      });
      return null;
    }
    this.gameContext = {
      gameId,
      token: session?.token || null,
      playerId: session?.playerId || null,
      spectator,
    };
    this.stateHandler = onState;
    document.body.dataset.spectator = String(spectator);
    await this.connect();
    const type = spectator ? "game:spectate" : "game:resume";
    const response = await this.request(
      type,
      spectator ? { gameId, code: getSpectatorCode(gameId) } : { gameId, token: session?.token }
    );
    this.lastRevision = response.revision || 0;
    this.seenChatIds = new Set((response.chat || response.room?.chat || []).map((item) => item.id));
    if (this.serverless) {
      if (response.state) this.acceptState({ gameId, revision: response.revision, state: response.state });
      clearInterval(this.pollTimer);
      this.pollTimer = setInterval(() => this.pollServerlessGame(), 2000);
    }
    return response;
  }

  async restoreLastGame(onState) {
    if (!this.serverless) return null;
    await this.connect();
    const response = await this.requestServerless("session:get");
    if (!response.room?.gameId || !response.playerId) return null;
    saveMultiplayerSession(response.room.gameId, { playerId: response.playerId, token: null });
    setActiveGame(response.room.gameId);
    if (response.room.state) writeGameState(response.room.state);
    const joined = await this.attachGame({ gameId: response.room.gameId }, onState);
    return { ...joined, role: response.role, playerId: response.playerId };
  }

  resumeContext() {
    const context = this.gameContext;
    if (!context || this.socket?.readyState !== WebSocket.OPEN) return;
    const type = context.spectator ? "game:spectate" : "game:resume";
    this.socket.send(
      JSON.stringify({
        type,
        payload: context.spectator
          ? { gameId: context.gameId }
          : { gameId: context.gameId, token: context.token },
      })
    );
  }

  publishGameState(game) {
    if (!game?.gameId || isSpectatorGame(game.gameId)) return;
    this.queuedState = JSON.parse(JSON.stringify(game));
    if (this.flushScheduled) return;
    this.flushScheduled = true;
    queueMicrotask(() => {
      this.flushScheduled = false;
      this.flushState();
    });
  }

  flushState() {
    if (
      !this.queuedState ||
      this.updateInFlight ||
      !this.gameContext ||
      this.gameContext.spectator ||
      (!this.serverless && this.socket?.readyState !== WebSocket.OPEN)
    )
      return;
    const state = this.queuedState;
    this.queuedState = null;
    this.updateInFlight = true;
    this.request("game:update", {
      gameId: state.gameId,
      baseRevision: Number.isSafeInteger(state.syncRevision) ? state.syncRevision : 0,
      state,
    })
      .then((result) => {
        if (result.state) {
          this.acceptState(result);
          this.dispatch("state-conflict", result);
        } else {
          this.acceptRevision(result);
        }
      })
      .catch((error) => {
        this.dispatch("connection-error", { message: error.message });
      })
      .finally(() => {
        this.updateInFlight = false;
        if (this.queuedState) this.flushState();
      });
  }

  stop() {
    this.keepAlive = false;
    this.gameContext = null;
    this.queuedState = null;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    clearInterval(this.pollTimer);
    clearInterval(this.lobbyPollTimer);
    this.pollTimer = null;
    this.lobbyPollTimer = null;
    this.socket?.close();
  }
}

export const eventsBus = new EventBusClient();
