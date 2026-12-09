"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { WebSocket, WebSocketServer } = require("ws");

const MAX_PLAYERS = 6;
const MAX_MESSAGE_LENGTH = 500;
const MAX_STATE_BYTES = 256 * 1024;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const GRACE_PERIOD_MS = 5 * 60 * 1000;
const BANK_ID = "bank";
const MAX_TRANSACTION_AMOUNT = 999999999;

function boundedInteger(value, fallback, minimum, maximum) {
  const number = Number(value);
  return Number.isSafeInteger(number) ? Math.min(maximum, Math.max(minimum, number)) : fallback;
}

function cleanName(value) {
  const name = String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 24);
  if (!name) throw new Error("Saisissez un pseudonyme.");
  return name;
}

function cleanSettings(input = {}) {
  const modes = new Set(["standard", "quick", "async"]);
  const mode = modes.has(input.mode) ? input.mode : "standard";
  return {
    mode,
    visibility: input.visibility === "public" ? "public" : "private",
    maxPlayers: boundedInteger(input.maxPlayers, 6, 2, MAX_PLAYERS),
    startingBalance: boundedInteger(input.startingBalance, 1500, 0, 999999999),
    turnDurationSeconds:
      mode === "async" ? 0 : boundedInteger(input.turnDurationSeconds, mode === "quick" ? 45 : 120, 30, 600),
    gameDurationMinutes: boundedInteger(input.gameDurationMinutes, 0, 0, 10080),
    aiPlayers: boundedInteger(input.aiPlayers, 0, 0, MAX_PLAYERS - 1),
    allowSpectators: input.allowSpectators !== false,
    auctionsEnabled: mode === "quick" || input.auctionsEnabled !== false,
    freeParkingJackpot: Boolean(input.freeParkingJackpot),
    loansAllowed: Boolean(input.loansAllowed),
    rentMultiplier: mode === "quick" ? 2 : 1,
    targetWealth: mode === "quick" ? 5000 : 0,
  };
}

function tokenHash(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function matchesToken(token, hash) {
  if (typeof token !== "string" || typeof hash !== "string") return false;
  const supplied = Buffer.from(tokenHash(token), "hex");
  const expected = Buffer.from(hash, "hex");
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

function createToken() {
  return crypto.randomBytes(32).toString("base64url");
}

function createCode() {
  return Array.from({ length: 6 }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join("");
}

function makeGameState(room) {
  const players = room.players
    .filter((player) => player.role === "player")
    .map((player) => ({
      id: player.id,
      name: player.name,
      balance: room.settings.startingBalance,
      savingsBalance: 0,
      projectBalance: 0,
      isAbandoned: false,
    }));

  for (let index = 0; index < room.settings.aiPlayers; index += 1) {
    players.push({
      id: `bot-${crypto.randomUUID()}`,
      name: `Banque IA ${index + 1}`,
      balance: room.settings.startingBalance,
      savingsBalance: 0,
      projectBalance: 0,
      isBot: true,
      isAbandoned: false,
    });
  }

  const positions = Object.fromEntries(players.map((player) => [player.id, 0]));
  return {
    gameId: room.id,
    settings: { ...room.settings },
    status: "running",
    players,
    history: [],
    positions,
    activePlayer: 0,
    turnNumber: 0,
    doubles: {},
    owners: {},
    buildings: {},
    mortgages: {},
    installments: {},
    tradeOffers: [],
    boardLog: [],
    startedAt: Date.now(),
    syncRevision: 1,
  };
}

class MultiplayerServer {
  constructor(server, options = {}) {
    this.storagePath =
      options.storagePath ||
      process.env.CITADELLE_DATA_FILE ||
      path.join(__dirname, "..", ".runtime", "multiplayer-state.json");
    this.rooms = new Map();
    this.clients = new Map();
    this.turnTimers = new Map();
    this.gameTimers = new Map();
    this.wss = new WebSocketServer({
      server,
      path: "/events",
      maxPayload: MAX_STATE_BYTES,
      verifyClient: ({ origin, req }, done) => {
        if (!origin) return done(true);
        try {
          done(new URL(origin).host === req.headers.host);
        } catch {
          done(false, 403, "Invalid origin");
        }
      },
    });

    this.load();
    this.wss.on("connection", (socket) => {
      this.clients.set(socket, { gameId: null, playerId: null, role: null });
      socket.on("message", (data) => this.handleMessage(socket, data));
      socket.on("close", () => this.handleDisconnect(socket));
      socket.on("error", (error) => console.error("Multiplayer WebSocket error:", error.message));
    });
    this.graceTimer = setInterval(() => this.expireDisconnectedPlayers(), 10000);
    this.graceTimer.unref();
    for (const room of this.rooms.values()) {
      if (room.status === "running") {
        this.scheduleTurn(room);
        this.scheduleGameEnd(room);
      }
    }
  }

  load() {
    if (!fs.existsSync(this.storagePath)) return;
    try {
      const saved = JSON.parse(fs.readFileSync(this.storagePath, "utf8"));
      if (!saved || saved.version !== 1 || !Array.isArray(saved.rooms)) {
        throw new Error("Le fichier des parties multijoueur est invalide.");
      }
      saved.rooms.forEach((room) => {
        if (!room || typeof room.id !== "string" || !Array.isArray(room.players)) return;
        room.players.forEach((player) => {
          player.connected = false;
          if (room.status === "running" && !player.abandoned && !player.disconnectedAt) {
            player.disconnectedAt = Date.now();
            player.graceDeadlineAt = Date.now() + GRACE_PERIOD_MS;
          }
        });
        room.spectators = [];
        room.events = Array.isArray(room.events) ? room.events : [];
        room.chat = Array.isArray(room.chat) ? room.chat : [];
        this.rooms.set(room.id, room);
      });
    } catch (error) {
      throw new Error(`Impossible de charger les parties multijoueur : ${error.message}`);
    }
  }

  persist() {
    fs.mkdirSync(path.dirname(this.storagePath), { recursive: true });
    const temporaryPath = `${this.storagePath}.${process.pid}.tmp`;
    fs.writeFileSync(
      temporaryPath,
      JSON.stringify({
        version: 1,
        rooms: [...this.rooms.values()].map((room) => ({ ...room, spectators: undefined })),
      }),
      { mode: 0o600 }
    );
    fs.renameSync(temporaryPath, this.storagePath);
  }

  send(socket, type, payload = {}, requestId) {
    if (socket.readyState !== WebSocket.OPEN) return;
    const message = { type, payload };
    if (requestId) message.requestId = requestId;
    socket.send(JSON.stringify(message));
  }

  fail(socket, error, requestId) {
    this.send(socket, "error", { message: error.message || "Cette opération n'a pas abouti." }, requestId);
  }

  handleMessage(socket, data) {
    let message;
    try {
      message = JSON.parse(data.toString());
      if (
        !message ||
        typeof message.type !== "string" ||
        !message.payload ||
        typeof message.payload !== "object"
      ) {
        throw new Error("Le message reçu est invalide.");
      }
      this.route(socket, message);
    } catch (error) {
      this.fail(socket, error, message?.requestId);
    }
  }

  route(socket, message) {
    const { type, payload, requestId } = message;
    switch (type) {
      case "lobby:list":
        this.send(socket, "lobby:list", { rooms: this.publicRooms() }, requestId);
        break;
      case "lobby:create":
        this.createRoom(socket, payload, requestId);
        break;
      case "lobby:join":
        this.joinRoom(socket, payload, requestId);
        break;
      case "room:configure":
        this.configureRoom(socket, payload, requestId);
        break;
      case "room:start":
        this.startRoom(socket, payload, requestId);
        break;
      case "game:resume":
        this.resumeGame(socket, payload, requestId);
        break;
      case "game:spectate":
        this.spectateGame(socket, payload, requestId);
        break;
      case "game:update":
        this.updateGame(socket, payload, requestId);
        break;
      case "game:chat":
        this.sendChat(socket, payload, requestId);
        break;
      case "room:leave":
        this.leaveRoom(socket, payload, requestId);
        break;
      case "ping":
        this.send(socket, "pong", { time: Date.now() }, requestId);
        break;
      default:
        throw new Error("Type de message inconnu.");
    }
  }

  publicRooms() {
    return [...this.rooms.values()]
      .filter((room) => room.visibility === "public" && room.status === "waiting")
      .map((room) => ({
        gameId: room.id,
        mode: room.settings.mode,
        playerCount: room.players.filter((player) => player.role === "player" && !player.abandoned).length,
        maxPlayers: room.settings.maxPlayers,
        aiPlayers: room.settings.aiPlayers,
        hostName: room.players.find((player) => player.id === room.hostPlayerId)?.name || "Hôte",
        createdAt: room.createdAt,
      }))
      .sort((left, right) => left.createdAt - right.createdAt);
  }

  publicRoomUpdate() {
    const snapshot = { rooms: this.publicRooms() };
    this.wss.clients.forEach((client) => this.send(client, "lobby:update", snapshot));
  }

  roomView(room) {
    return {
      gameId: room.id,
      code: room.code,
      visibility: room.visibility,
      status: room.status,
      hostPlayerId: room.hostPlayerId,
      settings: room.settings,
      players: room.players.map((player) => ({
        id: player.id,
        name: player.name,
        role: player.role,
        isBot: Boolean(player.isBot),
        connected: Boolean(player.connected),
        abandoned: Boolean(player.abandoned),
      })),
      chat: room.chat.slice(-50),
      revision: room.revision,
      state: room.state,
      results: room.results || null,
      events: room.events.slice(-100),
    };
  }

  createRoom(socket, payload, requestId) {
    const name = cleanName(payload.name);
    const settings = cleanSettings(payload.settings);
    if (settings.aiPlayers + 1 > settings.maxPlayers)
      throw new Error("Les places sont limitées à six joueurs.");
    const token = createToken();
    const member = {
      id: crypto.randomUUID(),
      name,
      role: "player",
      tokenHash: tokenHash(token),
      connected: true,
      abandoned: false,
      joinedAt: Date.now(),
      disconnectedAt: null,
      graceDeadlineAt: null,
    };
    let code = createCode();
    while ([...this.rooms.values()].some((room) => room.code === code)) code = createCode();

    const room = {
      id: crypto.randomUUID(),
      code,
      visibility: settings.visibility,
      status: "waiting",
      hostPlayerId: member.id,
      settings,
      players: [member],
      state: null,
      revision: 0,
      results: null,
      events: [],
      chat: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      turnDeadlineAt: null,
      turnRemainingMs: null,
    };
    this.rooms.set(room.id, room);
    this.attach(socket, room, member, "player");
    this.persist();
    this.send(
      socket,
      "room:joined",
      {
        room: this.roomView(room),
        playerId: member.id,
        token,
        role: "player",
      },
      requestId
    );
    this.publicRoomUpdate();
  }

  joinRoom(socket, payload, requestId) {
    const code = String(payload.code || "")
      .trim()
      .toUpperCase();
    const roomId = String(payload.gameId || "");
    const room = this.rooms.get(roomId) || [...this.rooms.values()].find((item) => item.code === code);
    if (!room) throw new Error("Cette partie est introuvable.");
    if (room.status !== "waiting") throw new Error("Cette partie a déjà commencé.");
    const name = cleanName(payload.name);
    const playerCount = room.players.filter((player) => player.role === "player" && !player.abandoned).length;
    if (playerCount + room.settings.aiPlayers >= room.settings.maxPlayers) {
      throw new Error("Cette partie n'a plus de place disponible.");
    }
    if (
      room.players.some(
        (player) => player.name.toLocaleLowerCase("fr-FR") === name.toLocaleLowerCase("fr-FR")
      )
    ) {
      throw new Error("Ce pseudonyme est déjà utilisé dans cette partie.");
    }

    const token = createToken();
    const member = {
      id: crypto.randomUUID(),
      name,
      role: "player",
      tokenHash: tokenHash(token),
      connected: true,
      abandoned: false,
      joinedAt: Date.now(),
      disconnectedAt: null,
      graceDeadlineAt: null,
    };
    room.players.push(member);
    room.updatedAt = Date.now();
    this.attach(socket, room, member, "player");
    this.persist();
    this.send(
      socket,
      "room:joined",
      {
        room: this.roomView(room),
        playerId: member.id,
        token,
        role: "player",
      },
      requestId
    );
    this.broadcastRoom(room);
    this.publicRoomUpdate();
  }

  configureRoom(socket, payload, requestId) {
    const { room, member } = this.requireHost(socket, payload.gameId);
    if (room.status !== "waiting") throw new Error("Les réglages sont verrouillés après le lancement.");
    const settings = cleanSettings(payload.settings);
    const humanPlayers = room.players.filter(
      (player) => player.role === "player" && !player.abandoned
    ).length;
    if (settings.aiPlayers + humanPlayers > settings.maxPlayers) {
      throw new Error("Le nombre de joueurs et de pions IA dépasse les places disponibles.");
    }
    room.visibility = settings.visibility;
    room.settings = settings;
    room.updatedAt = Date.now();
    this.persist();
    this.send(socket, "room:updated", { room: this.roomView(room), playerId: member.id }, requestId);
    this.broadcastRoom(room, socket);
    this.publicRoomUpdate();
  }

  startRoom(socket, payload, requestId) {
    const { room, member } = this.requireHost(socket, payload.gameId);
    if (room.status !== "waiting") throw new Error("Cette partie est déjà lancée.");
    const humans = room.players.filter((player) => player.role === "player" && !player.abandoned).length;
    if (humans + room.settings.aiPlayers < 2)
      throw new Error("Ajoutez au moins un autre joueur ou un pion IA.");
    if (humans + room.settings.aiPlayers > room.settings.maxPlayers)
      throw new Error("La table dépasse six joueurs.");

    room.state = makeGameState(room);
    room.status = "running";
    room.startedAt = Date.now();
    room.revision = 1;
    room.state.syncRevision = room.revision;
    room.events.push({ type: "game:started", at: Date.now(), playerId: member.id });
    room.updatedAt = Date.now();
    this.scheduleTurn(room);
    this.scheduleGameEnd(room);
    this.persist();
    this.broadcastRoom(room);
    this.broadcast(room, "game:state", {
      gameId: room.id,
      revision: room.revision,
      state: room.state,
      reason: "started",
    });
    this.broadcast(room, "game:notification", {
      gameId: room.id,
      kind: "turn",
      playerId: room.state.players[0].id,
      message: `À toi de jouer, ${room.state.players[0].name}.`,
    });
    this.send(socket, "room:started", { room: this.roomView(room) }, requestId);
    this.publicRoomUpdate();
  }

  resumeGame(socket, payload, requestId) {
    const room = this.rooms.get(String(payload.gameId || ""));
    if (!room) throw new Error("Cette partie n'est plus disponible.");
    const member = room.players.find((player) => matchesToken(payload.token, player.tokenHash));
    if (!member || member.role !== "player" || member.abandoned)
      throw new Error("Le jeton de reprise est invalide.");
    const wasDisconnected = !member.connected;
    member.connected = true;
    member.disconnectedAt = null;
    member.graceDeadlineAt = null;
    room.updatedAt = Date.now();
    this.attach(socket, room, member, "player");
    if (wasDisconnected && room.status === "running") this.resumeTurnIfNeeded(room);
    this.persist();
    this.send(
      socket,
      "game:joined",
      {
        room: this.roomView(room),
        state: room.state,
        revision: room.revision,
        playerId: member.id,
        role: "player",
      },
      requestId
    );
    this.broadcastRoom(room, socket);
  }

  spectateGame(socket, payload, requestId) {
    const gameId = String(payload.gameId || "");
    const code = String(payload.code || "")
      .trim()
      .toUpperCase();
    const room = this.rooms.get(gameId) || [...this.rooms.values()].find((item) => item.code === code);
    if (!room || !room.settings.allowSpectators)
      throw new Error("L'observation n'est pas disponible pour cette partie.");
    this.attach(socket, room, null, "spectator");
    this.send(
      socket,
      "game:joined",
      {
        room: this.roomView(room),
        state: room.state,
        revision: room.revision,
        playerId: null,
        role: "spectator",
      },
      requestId
    );
  }

  updateGame(socket, payload, requestId) {
    const client = this.clients.get(socket);
    const room = client && this.rooms.get(client.gameId);
    if (!room || client.role !== "player") throw new Error("Seuls les joueurs de la partie peuvent jouer.");
    if (room.status !== "running" || !room.state) throw new Error("Cette partie n'est pas en cours.");
    if (payload.gameId !== room.id || payload.baseRevision !== room.revision) {
      this.send(
        socket,
        "game:conflict",
        {
          gameId: room.id,
          revision: room.revision,
          state: room.state,
        },
        requestId
      );
      return;
    }
    const state = payload.state;
    if (!this.validGameState(room, state)) throw new Error("L'état de partie envoyé est invalide.");

    const previousState = room.state;
    const previousActivePlayer = previousState.activePlayer;
    const nextRevision = room.revision + 1;
    state.syncRevision = nextRevision;
    room.state = state;
    room.revision = nextRevision;
    room.updatedAt = Date.now();
    room.events.push({
      type: "game:updated",
      at: room.updatedAt,
      playerId: client.playerId,
      revision: nextRevision,
      transactionCount: Array.isArray(state.history) ? state.history.length : 0,
    });
    room.events = room.events.slice(-500);

    state.status = "running";
    state.settings = { ...room.settings };
    this.scheduleTurn(room);
    this.persist();
    this.send(socket, "game:update:accepted", { gameId: room.id, revision: room.revision }, requestId);
    this.broadcast(
      room,
      "game:state",
      {
        gameId: room.id,
        revision: room.revision,
        state: room.state,
        sourcePlayerId: client.playerId,
      },
      socket
    );
    if (room.state.activePlayer !== previousActivePlayer && room.status === "running") {
      const active = room.state.players[room.state.activePlayer];
      this.broadcast(room, "game:notification", {
        gameId: room.id,
        kind: "turn",
        playerId: active?.id,
        message: active ? `À toi de jouer, ${active.name}.` : "Le tour a changé.",
      });
    }
    const previousHistoryLength = previousState.history.length;
    if (room.state.history.length > previousHistoryLength) {
      const transaction = room.state.history[room.state.history.length - 1];
      this.broadcast(room, "game:notification", {
        gameId: room.id,
        kind: "activity",
        playerId: transaction.to,
        message: transaction.description || "Une opération a été enregistrée.",
      });
    }
  }

  validGameState(room, state) {
    if (!state || typeof state !== "object" || state.gameId !== room.id) return false;
    if (!Array.isArray(state.players) || state.players.length < 2 || state.players.length > MAX_PLAYERS)
      return false;
    if (!Array.isArray(state.history) || !Array.isArray(state.boardLog)) return false;
    if (
      !Number.isSafeInteger(state.activePlayer) ||
      state.activePlayer < 0 ||
      state.activePlayer >= state.players.length
    )
      return false;
    if (state.players.length !== room.state?.players.length) return false;
    const knownPlayers = new Map(room.state.players.map((player) => [player.id, player]));
    if (
      state.players.some((player, index) => {
        const known = player && knownPlayers.get(player.id);
        return (
          !known ||
          player.id !== room.state.players[index].id ||
          player.name !== known.name ||
          Boolean(player.isBot) !== Boolean(known.isBot) ||
          Boolean(player.isAbandoned) !== Boolean(known.isAbandoned) ||
          !Number.isSafeInteger(player.balance) ||
          player.balance < 0 ||
          !Number.isSafeInteger(state.positions?.[player.id]) ||
          state.positions[player.id] < 0 ||
          state.positions[player.id] >= 40
        );
      })
    )
      return false;
    try {
      return (
        this.assetsAreValid(room, state) &&
        this.historyMatchesBalances(room, state) &&
        Buffer.byteLength(JSON.stringify(state)) <= MAX_STATE_BYTES
      );
    } catch {
      return false;
    }
  }

  historyMatchesBalances(room, state) {
    const startingBalance = room.settings?.startingBalance;
    if (!Number.isSafeInteger(startingBalance)) return false;
    const balances = new Map(state.players.map((player) => [player.id, startingBalance]));
    for (const entry of state.history) {
      if (
        !entry ||
        typeof entry !== "object" ||
        !Number.isSafeInteger(entry.amount) ||
        entry.amount < 0 ||
        entry.amount > MAX_TRANSACTION_AMOUNT
      ) {
        return false;
      }
      if (entry.from !== undefined || entry.to !== undefined) {
        if (typeof entry.from !== "string" || typeof entry.to !== "string") return false;
        if (entry.from !== BANK_ID && !balances.has(entry.from)) return false;
        if (entry.to !== BANK_ID && !balances.has(entry.to)) return false;
      }
      if (entry.changes === undefined || entry.changes === null) continue;
      if (typeof entry.changes !== "object" || Array.isArray(entry.changes)) return false;
      for (const [playerId, delta] of Object.entries(entry.changes)) {
        if (!balances.has(playerId) || !Number.isSafeInteger(delta)) return false;
        if (delta < 0 && balances.get(playerId) + delta < 0) return false;
        balances.set(playerId, balances.get(playerId) + delta);
      }
    }
    return state.players.every((player) => {
      if (player.isAbandoned) return player.balance === 0;
      return player.balance === balances.get(player.id);
    });
  }

  assetsAreValid(room, state) {
    const playerIds = new Set(state.players.map((player) => player.id));
    const owners = state.owners ?? {};
    if (typeof owners !== "object" || Array.isArray(owners)) return false;
    for (const [propertyId, ownerId] of Object.entries(owners)) {
      if (typeof propertyId !== "string" || propertyId === "" || !playerIds.has(ownerId)) return false;
    }
    const buildings = state.buildings ?? {};
    if (typeof buildings !== "object" || Array.isArray(buildings)) return false;
    for (const [propertyId, building] of Object.entries(buildings)) {
      if (!owners[propertyId]) return false;
      if (!building || typeof building !== "object" || Array.isArray(building)) return false;
      if (!Number.isSafeInteger(building.houses) || building.houses < 0 || building.houses > 4) return false;
      if (typeof building.hotel !== "boolean") return false;
      if (building.hotel && building.houses !== 0) return false;
    }
    const mortgages = state.mortgages ?? {};
    if (typeof mortgages !== "object" || Array.isArray(mortgages)) return false;
    for (const [propertyId, mortgaged] of Object.entries(mortgages)) {
      if (!owners[propertyId] || mortgaged !== true) return false;
    }
    const installments = state.installments ?? {};
    if (typeof installments !== "object" || Array.isArray(installments)) return false;
    for (const [propertyId, plan] of Object.entries(installments)) {
      if (!owners[propertyId]) return false;
      if (!plan || typeof plan !== "object" || Array.isArray(plan)) return false;
    }
    const doubles = state.doubles ?? {};
    if (typeof doubles !== "object" || Array.isArray(doubles)) return false;
    for (const [playerId, count] of Object.entries(doubles)) {
      if (!playerIds.has(playerId)) return false;
      if (!Number.isSafeInteger(count) || count < 0 || count > 2) return false;
    }
    return true;
  }

  sendChat(socket, payload, requestId) {
    const client = this.clients.get(socket);
    const room = client && this.rooms.get(client.gameId);
    if (!room || client.role !== "player" || room.status === "archived") {
      throw new Error("La messagerie est réservée aux joueurs de la partie.");
    }
    const text = String(payload.text || "")
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .trim()
      .slice(0, MAX_MESSAGE_LENGTH);
    if (!text) throw new Error("Le message est vide.");
    const member = room.players.find((player) => player.id === client.playerId);
    if (!member || member.abandoned) throw new Error("Ce joueur ne peut plus écrire dans la partie.");
    const item = {
      id: crypto.randomUUID(),
      playerId: member.id,
      playerName: member.name,
      text,
      at: Date.now(),
    };
    room.chat.push(item);
    room.chat = room.chat.slice(-300);
    room.updatedAt = Date.now();
    this.persist();
    this.broadcast(room, "game:chat", { gameId: room.id, message: item });
    this.send(socket, "game:chat:sent", { message: item }, requestId);
  }

  leaveRoom(socket, payload, requestId) {
    const client = this.clients.get(socket);
    const room = client && this.rooms.get(client.gameId || String(payload.gameId || ""));
    if (!room || !client.playerId) throw new Error("Aucun siège joueur actif n'a été trouvé.");
    const member = room.players.find((player) => player.id === client.playerId);
    if (!member) throw new Error("Le siège joueur est introuvable.");
    if (room.status === "waiting") {
      room.players = room.players.filter((player) => player.id !== member.id);
      if (room.hostPlayerId === member.id) room.hostPlayerId = room.players[0]?.id || null;
      if (!room.players.length) this.rooms.delete(room.id);
    } else if (room.status === "running") {
      this.abandonPlayer(room, member);
    }
    this.clients.set(socket, { gameId: null, playerId: null, role: null });
    room.updatedAt = Date.now();
    this.persist();
    this.send(socket, "room:left", { gameId: room.id }, requestId);
    if (this.rooms.has(room.id)) this.broadcastRoom(room, socket);
    this.publicRoomUpdate();
  }

  abandonPlayer(room, member) {
    if (member.abandoned) return;
    member.abandoned = true;
    member.connected = false;
    member.disconnectedAt = null;
    member.graceDeadlineAt = null;
    const player = room.state?.players.find((item) => item.id === member.id);
    if (player) {
      player.balance = 0;
      player.isAbandoned = true;
      Object.keys(room.state.owners).forEach((propertyId) => {
        if (room.state.owners[propertyId] === player.id) {
          delete room.state.owners[propertyId];
          delete room.state.buildings[propertyId];
          delete room.state.mortgages[propertyId];
          delete room.state.installments[propertyId];
        }
      });
      room.state.history.push({
        from: player.id,
        to: "bank",
        amount: 0,
        description: `${player.name} a quitté la partie · patrimoine remis à la banque`,
        timestamp: Date.now(),
        changes: {},
        metadata: { action: "player-abandoned", playerId: player.id },
      });
      if (room.state.players[room.state.activePlayer]?.id === player.id) {
        this.advanceActivePlayer(room);
      }
    }
    room.events.push({ type: "player:abandoned", at: Date.now(), playerId: member.id });
    this.maybeFinishAfterDeparture(room);
    this.persist();
  }

  maybeFinishAfterDeparture(room) {
    const remaining = room.players.filter((player) => player.role === "player" && !player.abandoned);
    if (room.status === "running" && remaining.length <= 1) this.finishRoom(room, "last-player");
  }

  finishRoom(room, reason) {
    if (room.status === "finished") return;
    room.status = "finished";
    room.finishedAt = Date.now();
    room.finishReason = reason;
    room.turnDeadlineAt = null;
    this.clearTurnTimer(room.id);
    this.clearGameTimer(room.id);
    const members = new Map(room.players.map((player) => [player.id, player]));
    room.results = (room.state?.players || [])
      .map((player) => ({
        playerId: player.id,
        name: player.name,
        balance: player.balance,
        abandoned: Boolean(player.isAbandoned),
        isBot: Boolean(player.isBot),
        ownedProperties: Object.values(room.state.owners).filter((ownerId) => ownerId === player.id).length,
        connected: Boolean(members.get(player.id)?.connected),
      }))
      .sort(
        (left, right) => Number(left.abandoned) - Number(right.abandoned) || right.balance - left.balance
      );
    if (room.state) {
      room.state.status = "finished";
      room.state.finishedAt = room.finishedAt;
    }
    room.events.push({ type: "game:finished", at: room.finishedAt, reason });
    this.persist();
    this.broadcastRoom(room);
    this.broadcast(room, "game:finished", {
      gameId: room.id,
      reason,
      results: room.results,
      finishedAt: room.finishedAt,
    });
  }

  requireHost(socket, gameId) {
    const client = this.clients.get(socket);
    const room = client && this.rooms.get(client.gameId || String(gameId || ""));
    if (!room || client.role !== "player" || client.playerId !== room.hostPlayerId) {
      throw new Error("Seul l'hôte peut modifier les réglages ou lancer la partie.");
    }
    const member = room.players.find((player) => player.id === client.playerId);
    if (!member) throw new Error("Le siège de l'hôte est introuvable.");
    return { room, member };
  }

  attach(socket, room, member, role) {
    const previous = this.clients.get(socket);
    if (previous?.gameId && previous.gameId !== room.id) {
      const oldRoom = this.rooms.get(previous.gameId);
      const oldMember = oldRoom?.players.find((player) => player.id === previous.playerId);
      if (oldMember) this.disconnectMember(oldRoom, oldMember);
    }
    this.clients.set(socket, {
      gameId: room.id,
      playerId: member?.id || null,
      role,
    });
    if (member) {
      member.connected = true;
      member.disconnectedAt = null;
      member.graceDeadlineAt = null;
      this.resumeTurnIfNeeded(room);
    }
  }

  handleDisconnect(socket) {
    const client = this.clients.get(socket);
    this.clients.delete(socket);
    if (!client?.gameId || client.role !== "player") return;
    const room = this.rooms.get(client.gameId);
    const member = room?.players.find((player) => player.id === client.playerId);
    if (!room || !member) return;
    const otherConnection = [...this.clients.values()].some(
      (item) => item.gameId === room.id && item.playerId === member.id && item.role === "player"
    );
    if (otherConnection) return;
    this.disconnectMember(room, member);
    this.broadcastRoom(room);
    this.persist();
  }

  disconnectMember(room, member) {
    if (member.abandoned) return;
    member.connected = false;
    member.disconnectedAt = Date.now();
    member.graceDeadlineAt = member.disconnectedAt + GRACE_PERIOD_MS;
    if (room.state?.players[room.state.activePlayer]?.id === member.id && room.turnDeadlineAt) {
      room.turnRemainingMs = Math.max(0, room.turnDeadlineAt - Date.now());
      room.turnDeadlineAt = null;
      this.clearTurnTimer(room.id);
    }
    room.updatedAt = Date.now();
  }

  expireDisconnectedPlayers() {
    const now = Date.now();
    for (const room of this.rooms.values()) {
      if (room.status !== "running") continue;
      let changed = false;
      room.players.forEach((member) => {
        if (!member.abandoned && member.graceDeadlineAt && member.graceDeadlineAt <= now) {
          this.abandonPlayer(room, member);
          changed = true;
        }
      });
      if (changed) {
        this.broadcastRoom(room);
        this.broadcast(room, "game:state", {
          gameId: room.id,
          revision: room.revision,
          state: room.state,
          reason: "player-abandoned",
        });
      }
    }
  }

  broadcastRoom(room, exceptSocket = null) {
    this.broadcast(room, "room:update", { room: this.roomView(room) }, exceptSocket);
  }

  broadcast(room, type, payload, exceptSocket = null) {
    this.wss.clients.forEach((socket) => {
      const client = this.clients.get(socket);
      if (socket !== exceptSocket && client?.gameId === room.id) this.send(socket, type, payload);
    });
  }

  resumeTurnIfNeeded(room) {
    if (room.status !== "running" || !room.settings.turnDurationSeconds) return;
    const active = room.state?.players[room.state.activePlayer];
    const member = room.players.find((player) => player.id === active?.id);
    if (member?.connected && room.turnRemainingMs !== null) {
      const delay = room.turnRemainingMs || room.settings.turnDurationSeconds * 1000;
      room.turnRemainingMs = null;
      room.turnDeadlineAt = Date.now() + delay;
      this.setTurnTimer(room, delay);
    }
  }

  scheduleTurn(room) {
    this.clearTurnTimer(room.id);
    if (room.status !== "running" || !room.settings.turnDurationSeconds) {
      room.turnDeadlineAt = null;
      room.turnRemainingMs = null;
      return;
    }
    const active = room.state?.players[room.state.activePlayer];
    if (!active || active.isAbandoned) return;
    const member = room.players.find((player) => player.id === active.id);
    if (member && !member.connected) {
      room.turnRemainingMs = room.settings.turnDurationSeconds * 1000;
      room.turnDeadlineAt = null;
      return;
    }
    const delay = active.isBot ? 2500 : room.settings.turnDurationSeconds * 1000;
    room.turnRemainingMs = null;
    room.turnDeadlineAt = Date.now() + delay;
    this.setTurnTimer(room, delay);
  }

  scheduleGameEnd(room) {
    this.clearGameTimer(room.id);
    if (room.status !== "running" || !room.settings.gameDurationMinutes) {
      room.gameEndsAt = null;
      return;
    }
    if (!room.gameEndsAt) {
      room.gameEndsAt = (room.startedAt || Date.now()) + room.settings.gameDurationMinutes * 60 * 1000;
    }
    const delay = Math.max(0, room.gameEndsAt - Date.now());
    const timer = setTimeout(() => this.finishRoom(room, "time-limit"), delay);
    timer.unref();
    this.gameTimers.set(room.id, timer);
  }

  setTurnTimer(room, delay) {
    this.clearTurnTimer(room.id);
    const timer = setTimeout(() => {
      this.turnTimers.delete(room.id);
      if (room.status !== "running") return;
      const active = room.state?.players[room.state.activePlayer];
      if (active?.isBot) this.runBotTurn(room, active);
      else this.skipTimedTurn(room);
    }, delay);
    timer.unref();
    this.turnTimers.set(room.id, timer);
  }

  clearTurnTimer(gameId) {
    const timer = this.turnTimers.get(gameId);
    if (timer) clearTimeout(timer);
    this.turnTimers.delete(gameId);
  }

  clearGameTimer(gameId) {
    const timer = this.gameTimers.get(gameId);
    if (timer) clearTimeout(timer);
    this.gameTimers.delete(gameId);
  }

  advanceActivePlayer(room) {
    const state = room.state;
    if (!state?.players.length) return;
    let index = state.activePlayer;
    for (let attempt = 0; attempt < state.players.length; attempt += 1) {
      index = (index + 1) % state.players.length;
      if (!state.players[index].isAbandoned) {
        state.activePlayer = index;
        break;
      }
    }
    state.turnNumber = (Number(state.turnNumber) || 0) + 1;
  }

  skipTimedTurn(room) {
    const player = room.state?.players[room.state.activePlayer];
    if (!player) return;
    this.advanceActivePlayer(room);
    room.state.boardLog.push({
      id: crypto.randomUUID(),
      type: "turn-timeout",
      playerId: player.id,
      at: Date.now(),
      message: `${player.name} n'a pas joué dans le délai · tour passé`,
    });
    room.revision += 1;
    room.state.syncRevision = room.revision;
    this.scheduleTurn(room);
    this.persist();
    this.broadcast(room, "game:state", {
      gameId: room.id,
      revision: room.revision,
      state: room.state,
      reason: "turn-timeout",
    });
    const active = room.state.players[room.state.activePlayer];
    this.broadcast(room, "game:notification", {
      gameId: room.id,
      kind: "turn",
      playerId: active?.id,
      message: active ? `À toi de jouer, ${active.name}.` : "Le tour a changé.",
    });
  }

  runBotTurn(room, bot) {
    if (room.status !== "running" || room.state.players[room.state.activePlayer]?.id !== bot.id) return;
    const state = room.state;
    const dieOne = crypto.randomInt(1, 7);
    const dieTwo = crypto.randomInt(1, 7);
    const total = dieOne + dieTwo;
    const previous = state.positions[bot.id] || 0;
    const next = (previous + total) % 40;
    state.positions[bot.id] = next;
    if (next < previous) {
      bot.balance += 200;
      state.history.push({
        from: "bank",
        to: bot.id,
        amount: 200,
        description: "Passage par la case Départ · Banque IA",
        timestamp: Date.now(),
        changes: { [bot.id]: 200 },
        metadata: { action: "bot-pass-go" },
      });
    }
    state.boardLog.push({
      id: crypto.randomUUID(),
      type: "bot-turn",
      playerId: bot.id,
      dice: [dieOne, dieTwo],
      at: Date.now(),
      message: `${bot.name} lance ${dieOne} et ${dieTwo}.`,
    });
    if (dieOne !== dieTwo) this.advanceActivePlayer(room);
    room.revision += 1;
    state.syncRevision = room.revision;
    this.scheduleTurn(room);
    this.persist();
    this.broadcast(room, "game:state", {
      gameId: room.id,
      revision: room.revision,
      state,
      reason: "bot-turn",
    });
    const active = state.players[state.activePlayer];
    this.broadcast(room, "game:notification", {
      gameId: room.id,
      kind: "turn",
      playerId: active?.id,
      message: active ? `À toi de jouer, ${active.name}.` : "Le tour a changé.",
    });
  }
}

function attachMultiplayer(server, options) {
  return new MultiplayerServer(server, options);
}

module.exports = { attachMultiplayer, cleanSettings, makeGameState };
