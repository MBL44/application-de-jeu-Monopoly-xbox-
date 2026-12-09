import {
  eventsBus,
  getActiveGameId,
  getMultiplayerSession,
  saveSpectatorCode,
  isSpectatorGame,
  MULTIPLAYER_PROFILE_KEY,
  readGameState,
  saveMultiplayerSession,
  setActiveGame,
  SPECTATOR_GAME_ID_KEY,
  writeGameState,
} from "../shared/events-bus.js";

const message = document.querySelector("#message");
const lobby = document.querySelector("#lobby");
const roomPanel = document.querySelector("#room-panel");
const publicRoomsList = document.querySelector("#public-rooms");
const playerNameInput = document.querySelector("#player-name");
let profile = loadProfile();
let currentRoom = null;
let currentPlayerId = null;
let currentRole = "player";
let redirecting = false;
let roomPollTimer = null;

function loadProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem(MULTIPLAYER_PROFILE_KEY) || "{}");
    return { name: typeof saved.name === "string" ? saved.name : "" };
  } catch {
    return { name: "" };
  }
}

function saveProfile() {
  profile.name = playerNameInput.value.trim();
  localStorage.setItem(MULTIPLAYER_PROFILE_KEY, JSON.stringify(profile));
}

function showMessage(text, success = false) {
  message.textContent = text;
  message.classList.toggle("success", success);
}

function playerName() {
  saveProfile();
  if (!profile.name) throw new Error("Saisissez un pseudonyme avant de rejoindre une partie.");
  return profile.name;
}

function statusLabel(status) {
  return status === "waiting"
    ? "En attente"
    : status === "running"
      ? "En cours"
      : status === "paused"
        ? "Suspendue"
        : status === "archived"
          ? "Archivée"
          : "Terminée";
}

function modeLabel(mode) {
  return mode === "quick" ? "Rapide" : mode === "async" ? "Asynchrone" : "Classique";
}

function renderPublicRooms(rooms = []) {
  publicRoomsList.replaceChildren();
  rooms.forEach((room) => {
    const row = document.createElement("li");
    row.className = "standalone-row public-room-row";
    const details = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = `${room.hostName} · ${modeLabel(room.mode)}`;
    const summary = document.createElement("p");
    summary.textContent = `${room.playerCount}/${room.maxPlayers} places · ${room.aiPlayers} pion${room.aiPlayers === 1 ? "" : "s"} IA`;
    details.append(title, summary);
    const join = document.createElement("button");
    join.type = "button";
    join.className = "quiet-button";
    join.textContent = "Rejoindre";
    join.addEventListener("click", () => joinRoom({ gameId: room.gameId }));
    row.append(details, join);
    publicRoomsList.append(row);
  });
  document.querySelector("#empty-rooms").hidden = rooms.length > 0;
}

function renderRoom(room) {
  const startedNow = currentRoom?.status === "waiting" && room.status === "running";
  currentRoom = room;
  lobby.hidden = true;
  roomPanel.hidden = false;
  document.querySelector("#room-eyebrow").textContent =
    room.visibility === "public" ? "SALON PUBLIC" : "SALON PRIVÉ";
  document.querySelector("#room-title").textContent =
    `Partie ${statusLabel(room.status).toLocaleLowerCase("fr-FR")}`;
  document.querySelector("#room-description").textContent =
    `${modeLabel(room.settings.mode)} · ${new Intl.NumberFormat("fr-FR").format(room.settings.startingBalance)} M au départ · ${room.settings.turnDurationSeconds ? `${room.settings.turnDurationSeconds} s par tour` : "sans minuterie"} · Instance ${room.gameId.slice(0, 8)}`;
  document.querySelector("#invite-code").textContent = room.code || "—";
  document.querySelector("#room-seat-count").textContent =
    `${room.players.filter((player) => player.role === "player" && !player.abandoned).length + room.settings.aiPlayers}/${room.settings.maxPlayers}`;

  const players = document.querySelector("#room-players");
  players.replaceChildren();
  room.players.forEach((player) => {
    const item = document.createElement("li");
    item.className = "standalone-row";
    const details = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = player.name + (player.id === room.hostPlayerId ? " · Hôte" : "");
    const subline = document.createElement("p");
    subline.textContent = player.abandoned
      ? "A quitté la partie"
      : player.connected
        ? "Connecté"
        : "Reconnexion en attente";
    details.append(name, subline);
    const status = document.createElement("span");
    status.className = "status-chip";
    status.textContent = player.connected ? "En ligne" : "Hors ligne";
    item.append(details, status);
    players.append(item);
  });
  for (let index = 0; index < room.settings.aiPlayers; index += 1) {
    const item = document.createElement("li");
    item.className = "standalone-row";
    item.textContent = `Banque IA ${index + 1} · Pion automatique`;
    players.append(item);
  }

  const isHost = currentPlayerId === room.hostPlayerId && currentRole === "player";
  const waiting = room.status === "waiting";
  document.querySelector("#room-settings-form").hidden = !isHost || !waiting;
  document.querySelector("#start-game").hidden = !isHost || !waiting;
  document.querySelector("#start-game").disabled =
    room.players.filter((player) => player.role === "player" && !player.abandoned).length +
      room.settings.aiPlayers <
    2;
  document.querySelector("#open-game").hidden = waiting || !room.state;
  document.querySelector("#open-game").textContent =
    room.status === "finished" ? "Voir les résultats" : "Ouvrir le plateau →";
  document.querySelector("#leave-room").hidden = currentRole === "spectator";
  document.querySelector("#leave-room").textContent = waiting ? "Quitter le salon" : "Abandonner la partie";
  document.querySelector("#copy-code").hidden = currentRole === "spectator";
  document.querySelector("#chat-form").hidden = currentRole === "spectator" || room.status === "finished";
  document.querySelector("#chat-text").disabled = currentRole === "spectator";

  const settings = room.settings;
  document.querySelector("#room-mode").value = settings.mode;
  document.querySelector("#room-visibility").value = room.visibility;
  document.querySelector("#room-starting-balance").value = settings.startingBalance;
  document.querySelector("#room-max-players").value = String(settings.maxPlayers);
  document.querySelector("#room-ai-players").value = String(settings.aiPlayers);
  document.querySelector("#room-spectators").checked = settings.allowSpectators;
  document.querySelector("#room-parking").checked = settings.freeParkingJackpot;
  document.querySelector("#room-loans").checked = settings.loansAllowed;

  renderChat(room.chat || []);
  renderResults(room.results || []);
  if (room.state) {
    writeGameState(room.state);
    if (startedNow) scheduleOpenGame();
  }
}

function renderChat(messages) {
  const list = document.querySelector("#chat-messages");
  list.replaceChildren();
  messages.forEach(appendChatMessage);
  list.scrollTop = list.scrollHeight;
}

function appendChatMessage(item) {
  const list = document.querySelector("#chat-messages");
  if (!list || list.querySelector(`[data-message-id="${CSS.escape(item.id)}"]`)) return;
  const row = document.createElement("li");
  row.className = "chat-message";
  row.dataset.messageId = item.id;
  const author = document.createElement("strong");
  author.textContent = item.playerName;
  const text = document.createElement("span");
  text.textContent = item.text;
  const time = document.createElement("time");
  time.dateTime = new Date(item.at).toISOString();
  time.textContent = new Date(item.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  row.append(author, text, time);
  list.append(row);
  list.scrollTop = list.scrollHeight;
}

function renderResults(results) {
  const panel = document.querySelector("#results-panel");
  const list = document.querySelector("#results-list");
  list.replaceChildren();
  panel.hidden = !results.length;
  results.forEach((result, index) => {
    const item = document.createElement("li");
    item.className = "standalone-row";
    const details = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = `${index + 1}. ${result.name}${result.abandoned ? " · Abandon" : ""}`;
    const summary = document.createElement("p");
    summary.textContent = `${new Intl.NumberFormat("fr-FR").format(result.balance)} M · ${result.ownedProperties} propriété${result.ownedProperties === 1 ? "" : "s"}`;
    details.append(name, summary);
    item.append(details);
    list.append(item);
  });
}

function scheduleOpenGame() {
  if (redirecting) return;
  redirecting = true;
  setTimeout(() => {
    const hubUrl = window.CITADELLE_URLS?.hub || "../../index.html";
    const target = new URL(hubUrl, location.href);
    target.searchParams.set("game", currentRoom.gameId);
    target.hash = "board";
    location.href = target.href;
  }, 350);
}

function currentSettings() {
  return {
    mode: document.querySelector("#mode").value,
    visibility: document.querySelector("#visibility").value,
    startingBalance: Number(document.querySelector("#starting-balance").value),
    maxPlayers: Number(document.querySelector("#max-players").value),
    aiPlayers: Number(document.querySelector("#ai-players").value),
    turnDurationSeconds: Number(document.querySelector("#turn-duration").value),
    gameDurationMinutes: Number(document.querySelector("#game-duration").value),
    allowSpectators: document.querySelector("#allow-spectators").checked,
    freeParkingJackpot: document.querySelector("#free-parking").checked,
    loansAllowed: document.querySelector("#loans-allowed").checked,
  };
}

function roomSettings() {
  return {
    mode: document.querySelector("#room-mode").value,
    visibility: document.querySelector("#room-visibility").value,
    startingBalance: Number(document.querySelector("#room-starting-balance").value),
    maxPlayers: Number(document.querySelector("#room-max-players").value),
    aiPlayers: Number(document.querySelector("#room-ai-players").value),
    turnDurationSeconds: currentRoom?.settings.turnDurationSeconds || 120,
    gameDurationMinutes: currentRoom?.settings.gameDurationMinutes || 0,
    allowSpectators: document.querySelector("#room-spectators").checked,
    freeParkingJackpot: document.querySelector("#room-parking").checked,
    loansAllowed: document.querySelector("#room-loans").checked,
  };
}

async function createRoom(event) {
  event.preventDefault();
  try {
    const name = playerName();
    const response = await eventsBus.request("lobby:create", { name, settings: currentSettings() });
    acceptJoinedRoom(response);
    showMessage("Salon créé. Partagez son code d'invitation avec les autres joueurs.", true);
  } catch (error) {
    showMessage(error.message);
  }
}

async function joinRoom({ code, gameId } = {}) {
  try {
    const response = await eventsBus.request("lobby:join", {
      code,
      gameId,
      name: playerName(),
    });
    acceptJoinedRoom(response);
    showMessage("Vous avez rejoint le salon.", true);
  } catch (error) {
    showMessage(error.message);
  }
}

function acceptJoinedRoom(response) {
  currentRoom = response.room;
  currentPlayerId = response.playerId;
  currentRole = response.role || "player";
  if (response.token) {
    saveMultiplayerSession(currentRoom.gameId, {
      playerId: currentPlayerId,
      token: response.token,
    });
  }
  localStorage.removeItem(SPECTATOR_GAME_ID_KEY);
  setActiveGame(currentRoom.gameId);
  if (response.state) writeGameState(response.state);
  renderRoom(currentRoom);
  startRoomPolling();
}

function startRoomPolling() {
  clearInterval(roomPollTimer);
  if (!eventsBus.serverless || currentRole === "spectator") return;
  roomPollTimer = setInterval(async () => {
    if (!currentRoom || currentRoom.status !== "waiting") return;
    try {
      const response = await eventsBus.request("room:get", {
        gameId: currentRoom.gameId,
        code: currentRoom.code,
      });
      if (response.room?.gameId === currentRoom.gameId) renderRoom(response.room);
    } catch (error) {
      showMessage(error.message);
    }
  }, 2500);
}

async function observeRoom() {
  try {
    const code = document.querySelector("#join-code").value.trim();
    if (!code) throw new Error("Saisissez le code ou l'identifiant de la partie.");
    const response = await eventsBus.request("game:spectate", { code, gameId: code });
    currentRoom = response.room;
    currentPlayerId = null;
    currentRole = "spectator";
    setActiveGame(currentRoom.gameId);
    localStorage.setItem(SPECTATOR_GAME_ID_KEY, currentRoom.gameId);
    saveSpectatorCode(currentRoom.gameId, currentRoom.code);
    if (response.state) writeGameState(response.state);
    renderRoom(currentRoom);
    await eventsBus.attachGame({ gameId: currentRoom.gameId }, (state) => {
      if (!currentRoom) return;
      currentRoom.state = state;
      if (state.status === "running") scheduleOpenGame();
    });
    showMessage("Mode spectateur : les actions de jeu sont désactivées.", true);
  } catch (error) {
    showMessage(error.message);
  }
}

function onConnection(status) {
  const badge = document.querySelector("#connection-status");
  badge.classList.toggle("is-connected", status.connected);
  badge.classList.toggle("is-offline", !status.connected);
  badge.classList.toggle("is-connecting", false);
  badge.lastChild.textContent = status.connected ? "Connecté" : "Reconnexion…";
}

document.querySelector("#create-form").addEventListener("submit", createRoom);
document.querySelector("#join-form").addEventListener("submit", (event) => {
  event.preventDefault();
  joinRoom({ code: document.querySelector("#join-code").value.trim() });
});
document.querySelector("#spectate-button").addEventListener("click", observeRoom);
document.querySelector("#refresh-rooms").addEventListener("click", async () => {
  try {
    const response = await eventsBus.request("lobby:list");
    renderPublicRooms(response.rooms);
  } catch (error) {
    showMessage(error.message);
  }
});
document.querySelector("#room-settings-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const response = await eventsBus.request("room:configure", {
      gameId: currentRoom.gameId,
      settings: roomSettings(),
    });
    currentRoom = response.room;
    renderRoom(currentRoom);
    showMessage("Les réglages du salon ont été mis à jour.", true);
  } catch (error) {
    showMessage(error.message);
  }
});
document.querySelector("#start-game").addEventListener("click", async () => {
  try {
    const response = await eventsBus.request("room:start", { gameId: currentRoom.gameId });
    currentRoom = response.room;
    setActiveGame(currentRoom.gameId);
    writeGameState(currentRoom.state);
    scheduleOpenGame();
  } catch (error) {
    showMessage(error.message);
  }
});
document.querySelector("#open-game").addEventListener("click", scheduleOpenGame);
document.querySelector("#leave-room").addEventListener("click", async () => {
  const abandon = currentRoom?.status === "running";
  if (abandon && !window.confirm("Quitter maintenant remettra votre patrimoine à la banque. Continuer ?"))
    return;
  try {
    await eventsBus.request("room:leave", { gameId: currentRoom.gameId });
    clearMultiplayerSession(currentRoom.gameId);
    setActiveGame(null);
    clearInterval(roomPollTimer);
    roomPollTimer = null;
    currentRoom = null;
    currentPlayerId = null;
    roomPanel.hidden = true;
    lobby.hidden = false;
    renderPublicRooms((await eventsBus.request("lobby:list")).rooms);
    showMessage(abandon ? "Vous avez quitté la partie." : "Vous avez quitté le salon.", true);
  } catch (error) {
    showMessage(error.message);
  }
});
document.querySelector("#copy-code").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(currentRoom.code);
    showMessage("Code d'invitation copié.", true);
  } catch {
    showMessage(`Code d'invitation : ${currentRoom.code}`);
  }
});
document.querySelector("#chat-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = document.querySelector("#chat-text");
  const text = input.value.trim();
  if (!text || !currentRoom) return;
  try {
    await eventsBus.request("game:chat", { gameId: currentRoom.gameId, text });
    input.value = "";
  } catch (error) {
    showMessage(error.message);
  }
});
playerNameInput.addEventListener("change", saveProfile);
eventsBus.on("connection", onConnection);
eventsBus.on("connection-error", (error) => showMessage(error.message));
eventsBus.on("lobby:list", (response) => renderPublicRooms(response.rooms));
eventsBus.on("lobby:update", (response) => renderPublicRooms(response.rooms));
eventsBus.on("room:update", (response) => {
  if (response.room?.gameId === currentRoom?.gameId) renderRoom(response.room);
});
eventsBus.on("game:chat", (response) => {
  if (response.gameId === currentRoom?.gameId && response.message) appendChatMessage(response.message);
});
eventsBus.on("game:state", (response) => {
  if (response.gameId === currentRoom?.gameId && response.state) {
    currentRoom.state = response.state;
    if (response.state.status === "running") scheduleOpenGame();
  }
});
eventsBus.on("game:finished", (response) => {
  if (response.gameId === currentRoom?.gameId) {
    currentRoom.status = "finished";
    currentRoom.results = response.results;
    renderRoom(currentRoom);
  }
});
eventsBus.on("state-conflict", () =>
  showMessage("Une modification concurrente a été reçue; l'état du serveur a été rechargé.")
);
eventsBus.on("notification", (notification) => showMessage(notification.message, true));

playerNameInput.value = profile.name;
const activeGameId = getActiveGameId();
if (activeGameId) {
  const localGame = readGameState(activeGameId);
  const spectator = isSpectatorGame(activeGameId);
  currentRoom = { gameId: activeGameId, status: localGame?.status || "running" };
  currentRole = spectator ? "spectator" : "player";
  currentPlayerId = getMultiplayerSession(activeGameId)?.playerId || null;
  eventsBus
    .attachGame({ gameId: activeGameId }, (state) => {
      if (currentRoom) {
        currentRoom.state = state;
        if (state.status === "running") scheduleOpenGame();
      }
    })
    .then((response) => {
      if (response?.room) {
        currentRoomIdFromResponse(response);
      }
    })
    .catch((error) => showMessage(error.message));
} else if (eventsBus.serverless) {
  eventsBus
    .restoreLastGame((state) => {
      if (state.status === "running") scheduleOpenGame();
    })
    .then((response) => {
      if (response?.room) {
        currentRoom = response.room;
        currentPlayerId = response.playerId;
        currentRole = response.role || "player";
        renderRoom(currentRoom);
        startRoomPolling();
      }
    })
    .catch((error) => showMessage(error.message));
}

function currentRoomIdFromResponse(response) {
  currentRoom = response.room;
  currentPlayerId = response.playerId;
  currentRole = response.role || currentRole;
  if (response.state) writeGameState(response.state);
  if (currentRole === "spectator") localStorage.setItem(SPECTATOR_GAME_ID_KEY, currentRoom.gameId);
  renderRoom(currentRoom);
  startRoomPolling();
}

eventsBus
  .connect()
  .then(() => eventsBus.request("lobby:list"))
  .then((response) => {
    renderPublicRooms(response.rooms);
  })
  .catch((error) => showMessage(error.message));
