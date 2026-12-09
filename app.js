"use strict";

import {
  eventsBus,
  GAME_STORAGE_KEY,
  getActiveGameId,
  getGameStorageKey,
  getMultiplayerSession,
  isSpectatorGame,
  writeGameState,
} from "./apps/shared/events-bus.js";

const STORAGE_KEY = GAME_STORAGE_KEY;
const CASES_STORAGE_KEY = "citadelle-authority-cases-v1";
const BANK_ID = "bank";
const MAX_PLAYERS = 6;
const MAX_AMOUNT = 999999999;
const VALID_VIEWS = ["hub", "board", "bank", "properties", "travel", "authority", "pay", "admin"];

const BOARD_TILES = [
  "Départ",
  "Allée des Jardins",
  "Caisse du quartier",
  "Rue des Sources",
  "Contribution municipale",
  "Port Aurore",
  "Rue des Étoiles",
  "Événement",
  "Avenue des Pins",
  "Avenue Centrale",
  "Caserne / simple visite",
  "Boulevard des Érables",
  "Service électrique",
  "Avenue des Roses",
  "Rue des Cerisiers",
  "Port Boréal",
  "Avenue Mélodie",
  "Caisse du quartier",
  "Boulevard des Artistes",
  "Place des Lanternes",
  "Place tranquille",
  "Avenue Horizon",
  "Événement",
  "Boulevard des Collines",
  "Avenue des Ormes",
  "Port du Nord",
  "Quartier des Archives",
  "Place du Marché",
  "Service des eaux",
  "Rue des Tisserands",
  "Direction la caserne",
  "Avenue du Lac",
  "Avenue du Château",
  "Caisse du quartier",
  "Boulevard des Hibiscus",
  "Port Delta",
  "Événement",
  "Avenue des Lumières",
  "Taxe culturelle",
  "Rue du Lys",
];

const PROPERTIES = [
  {
    id: "belleville",
    name: "Allée des Jardins",
    group: "Marron",
    color: "brown",
    price: 60,
    houseCost: 50,
    tile: 1,
  },
  {
    id: "lecourbe",
    name: "Rue des Sources",
    group: "Marron",
    color: "brown",
    price: 60,
    houseCost: 50,
    tile: 3,
  },
  {
    id: "vaugirard",
    name: "Rue des Étoiles",
    group: "Bleu clair",
    color: "light-blue",
    price: 100,
    houseCost: 50,
    tile: 6,
  },
  {
    id: "courcelles",
    name: "Avenue des Pins",
    group: "Bleu clair",
    color: "light-blue",
    price: 100,
    houseCost: 50,
    tile: 8,
  },
  {
    id: "republique",
    name: "Avenue Centrale",
    group: "Bleu clair",
    color: "light-blue",
    price: 120,
    houseCost: 50,
    tile: 9,
  },
  {
    id: "villette",
    name: "Boulevard des Érables",
    group: "Rose",
    color: "pink",
    price: 140,
    houseCost: 100,
    tile: 11,
  },
  {
    id: "neuilly",
    name: "Avenue des Roses",
    group: "Rose",
    color: "pink",
    price: 140,
    houseCost: 100,
    tile: 13,
  },
  {
    id: "paradis",
    name: "Rue des Cerisiers",
    group: "Rose",
    color: "pink",
    price: 160,
    houseCost: 100,
    tile: 14,
  },
  {
    id: "mozart",
    name: "Avenue Mélodie",
    group: "Orange",
    color: "orange",
    price: 180,
    houseCost: 100,
    tile: 16,
  },
  {
    id: "saint-michel",
    name: "Boulevard des Artistes",
    group: "Orange",
    color: "orange",
    price: 180,
    houseCost: 100,
    tile: 18,
  },
  {
    id: "pigalle",
    name: "Place des Lanternes",
    group: "Orange",
    color: "orange",
    price: 200,
    houseCost: 100,
    tile: 19,
  },
  {
    id: "matignon",
    name: "Avenue Horizon",
    group: "Rouge",
    color: "red",
    price: 220,
    houseCost: 150,
    tile: 21,
  },
  {
    id: "malesherbes",
    name: "Boulevard des Collines",
    group: "Rouge",
    color: "red",
    price: 220,
    houseCost: 150,
    tile: 23,
  },
  {
    id: "henri-martin",
    name: "Avenue des Ormes",
    group: "Rouge",
    color: "red",
    price: 240,
    houseCost: 150,
    tile: 24,
  },
  {
    id: "faubourg",
    name: "Quartier des Archives",
    group: "Jaune",
    color: "yellow",
    price: 260,
    houseCost: 150,
    tile: 26,
  },
  {
    id: "bourse",
    name: "Place du Marché",
    group: "Jaune",
    color: "yellow",
    price: 260,
    houseCost: 150,
    tile: 27,
  },
  {
    id: "lafayette",
    name: "Rue des Tisserands",
    group: "Jaune",
    color: "yellow",
    price: 280,
    houseCost: 150,
    tile: 29,
  },
  {
    id: "breteuil",
    name: "Avenue du Lac",
    group: "Vert",
    color: "green",
    price: 300,
    houseCost: 200,
    tile: 31,
  },
  {
    id: "foch",
    name: "Avenue du Château",
    group: "Vert",
    color: "green",
    price: 320,
    houseCost: 200,
    tile: 32,
  },
  {
    id: "capucines",
    name: "Boulevard des Hibiscus",
    group: "Vert",
    color: "green",
    price: 320,
    houseCost: 200,
    tile: 34,
  },
  {
    id: "champs-elysees",
    name: "Avenue des Lumières",
    group: "Bleu foncé",
    color: "dark-blue",
    price: 350,
    houseCost: 200,
    tile: 37,
  },
  {
    id: "paix",
    name: "Rue du Lys",
    group: "Bleu foncé",
    color: "dark-blue",
    price: 400,
    houseCost: 200,
    tile: 39,
  },
  {
    id: "gare-montparnasse",
    name: "Port Aurore",
    group: "Ports",
    color: "rail",
    type: "station",
    price: 200,
    tile: 5,
  },
  {
    id: "gare-lyon",
    name: "Port Boréal",
    group: "Ports",
    color: "rail",
    type: "station",
    price: 200,
    tile: 15,
  },
  {
    id: "gare-nord",
    name: "Port du Nord",
    group: "Ports",
    color: "rail",
    type: "station",
    price: 200,
    tile: 25,
  },
  {
    id: "gare-saint-lazare",
    name: "Port Delta",
    group: "Ports",
    color: "rail",
    type: "station",
    price: 200,
    tile: 35,
  },
  {
    id: "electricite",
    name: "Service électrique",
    group: "Compagnies",
    color: "utility",
    type: "utility",
    price: 150,
    tile: 12,
  },
  {
    id: "eaux",
    name: "Service des eaux",
    group: "Compagnies",
    color: "utility",
    type: "utility",
    price: 150,
    tile: 28,
  },
];

const TRAVEL_OFFERS = [
  {
    id: "escale-paris",
    title: "Escapade parisienne",
    place: "Paris, France",
    nights: 2,
    price: 180,
    tone: "travel-paris",
    tag: "Séjour citadin",
  },
  {
    id: "train-lyon",
    title: "Cap sur Lyon",
    place: "Lyon, France",
    nights: 1,
    price: 120,
    tone: "travel-lyon",
    tag: "Escale en train",
  },
  {
    id: "weekend-cote",
    title: "Week-end en bord de mer",
    place: "Côte d'Azur, France",
    nights: 3,
    price: 260,
    tone: "travel-coast",
    tag: "Coup de cœur",
  },
];

const setupScreen = document.querySelector("#bank-setup-screen");
const bankGameScreen = document.querySelector("#bank-game-screen");
const setupForm = document.querySelector("#setup-form");
const setupPlayers = document.querySelector("#setup-players");
const startingBalanceInput = document.querySelector("#starting-balance");
const transactionForm = document.querySelector("#transaction-form");
const payerSelect = document.querySelector("#payer-select");
const receiverSelect = document.querySelector("#receiver-select");
const statusMessage = document.querySelector("#status-message");
const propertiesList = document.querySelector("#properties-list");
const payItemSelect = document.querySelector("#pay-item");

let state = loadGame();
let declarationCases = loadCases();
let currentView = "hub";
let hubChatMessages = [];

function loadGame() {
  const saved = localStorage.getItem(getGameStorageKey(STORAGE_KEY, getActiveGameId()));
  if (!saved) return null;

  try {
    const parsed = JSON.parse(saved);
    if (
      !parsed ||
      !Array.isArray(parsed.players) ||
      !Array.isArray(parsed.history) ||
      parsed.players.length < 2 ||
      parsed.players.length > MAX_PLAYERS ||
      parsed.players.some(
        (player) =>
          !player ||
          typeof player.id !== "string" ||
          typeof player.name !== "string" ||
          !Number.isSafeInteger(player.balance)
      )
    ) {
      throw new Error("La partie sauvegardée est invalide.");
    }

    parsed.positions = parsed.positions || Object.fromEntries(parsed.players.map((player) => [player.id, 0]));
    parsed.activePlayer = Number.isInteger(parsed.activePlayer)
      ? parsed.activePlayer % parsed.players.length
      : 0;
    parsed.doubles = parsed.doubles || {};
    parsed.owners = parsed.owners || {};
    parsed.buildings = parsed.buildings || {};
    parsed.mortgages = parsed.mortgages || {};
    parsed.installments = parsed.installments || {};
    parsed.tradeOffers = Array.isArray(parsed.tradeOffers) ? parsed.tradeOffers : [];
    parsed.boardLog = Array.isArray(parsed.boardLog) ? parsed.boardLog : [];
    parsed.turnNumber = Number.isSafeInteger(parsed.turnNumber) ? parsed.turnNumber : parsed.boardLog.length;
    return parsed;
  } catch (error) {
    statusMessage.textContent = `Impossible de lire la partie sauvegardée : ${error.message}`;
    return null;
  }
}

function saveGame() {
  try {
    if (state && isSpectatorGame(state.gameId || getActiveGameId())) return false;
    writeGameState(state, { publish: Boolean(state?.gameId) });
    return true;
  } catch (error) {
    showStatus(`La sauvegarde a échoué : ${error.message}`);
    return false;
  }
}

function loadCases() {
  const saved = localStorage.getItem(getGameStorageKey(CASES_STORAGE_KEY));
  if (!saved) return [];
  try {
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed)) throw new Error("Les dossiers sauvegardés sont invalides.");
    return parsed;
  } catch (error) {
    showStatus(`Impossible de lire les déclarations sauvegardées : ${error.message}`);
    return [];
  }
}

function saveCases() {
  try {
    localStorage.setItem(getGameStorageKey(CASES_STORAGE_KEY), JSON.stringify(declarationCases));
  } catch (error) {
    showStatus(`La sauvegarde du dossier a échoué : ${error.message}`);
  }
}

function showStatus(message) {
  statusMessage.textContent = message;
}

function clearStatus() {
  statusMessage.textContent = "";
}

function formatMoney(value) {
  return `${new Intl.NumberFormat("fr-FR").format(value)} M`;
}

function escapeText(value) {
  return String(value);
}

function makeSetupPlayer(name = "", removable = true) {
  if (setupPlayers.children.length >= MAX_PLAYERS) {
    showStatus(`Une partie ne peut pas dépasser ${MAX_PLAYERS} joueurs.`);
    return;
  }

  const row = document.createElement("div");
  row.className = "setup-player-row";
  const number = document.createElement("span");
  number.className = "player-number";
  number.textContent = String(setupPlayers.children.length + 1).padStart(2, "0");

  const input = document.createElement("input");
  input.type = "text";
  input.name = "playerName";
  input.maxLength = 24;
  input.placeholder = `Joueur ${setupPlayers.children.length + 1}`;
  input.autocomplete = "off";
  input.value = name;
  input.setAttribute("aria-label", `Nom du joueur ${setupPlayers.children.length + 1}`);
  input.required = true;
  row.append(number, input);

  if (removable && setupPlayers.children.length >= 2) {
    const removeButton = document.createElement("button");
    removeButton.className = "remove-player-button";
    removeButton.type = "button";
    removeButton.textContent = "×";
    removeButton.setAttribute("aria-label", `Retirer le joueur ${setupPlayers.children.length + 1}`);
    removeButton.addEventListener("click", () => {
      row.remove();
      refreshSetupPlayerNumbers();
    });
    row.append(removeButton);
  }
  setupPlayers.append(row);
}

function refreshSetupPlayerNumbers() {
  [...setupPlayers.children].forEach((row, index) => {
    const input = row.querySelector("input");
    row.querySelector(".player-number").textContent = String(index + 1).padStart(2, "0");
    input.placeholder = `Joueur ${index + 1}`;
    input.setAttribute("aria-label", `Nom du joueur ${index + 1}`);
    const removeButton = row.querySelector(".remove-player-button");
    if (removeButton) removeButton.setAttribute("aria-label", `Retirer le joueur ${index + 1}`);
  });
}

function navigateTo(view) {
  if (!VALID_VIEWS.includes(view)) view = "hub";
  currentView = view;
  document.querySelectorAll(".view").forEach((element) => {
    element.hidden = element.dataset.view !== view;
  });
  document.querySelectorAll(".app-nav [data-view]").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === view);
    if (button.dataset.view === view) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  if (window.location.hash !== `#${view}`) window.location.hash = view;
  clearStatus();
  renderAll();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderAll() {
  document.body.dataset.spectator = String(isSpectatorGame(state?.gameId));
  renderHub();
  renderBank();
  renderBoard();
  renderProperties();
  renderTravel();
  renderAuthority();
  renderPay();
  renderAdmin();
  if (isSpectatorGame(state?.gameId)) {
    document.querySelectorAll("main button, main input, main select, main textarea").forEach((control) => {
      control.disabled = true;
    });
  }
}

function playerById(id) {
  return state && state.players.find((player) => player.id === id);
}

function playerName(id) {
  if (id === BANK_ID) return "Banque";
  const player = playerById(id);
  return player ? player.name : "Joueur";
}

function addActivity(text) {
  if (!state) return;
  state.boardLog.unshift({
    text,
    time: new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }),
    timestamp: Date.now(),
  });
  state.boardLog = state.boardLog.slice(0, 20);
}

function recordTransaction(from, to, amount, description, metadata = {}) {
  if (!state || from === to || !Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_AMOUNT)
    return false;

  const payer = from !== BANK_ID ? playerById(from) : null;
  if (payer && payer.balance < amount) return false;

  const changes = {};
  if (from !== BANK_ID) changes[from] = -amount;
  if (to !== BANK_ID) changes[to] = amount;
  state.players.forEach((player) => {
    if (changes[player.id]) player.balance += changes[player.id];
  });
  const transaction = {
    from,
    to,
    amount,
    description,
    time: new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }),
    timestamp: Date.now(),
    changes,
    metadata,
  };
  state.history.push(transaction);
  state.updatedAt = transaction.timestamp;
  saveGame();
  return true;
}

function renderHub() {
  const playerCount = document.querySelector("#hub-player-count");
  const gameStatus = document.querySelector("#hub-game-status");
  const lastActivity = document.querySelector("#hub-last-activity");
  const activityList = document.querySelector("#hub-activity-list");
  const active = Boolean(state);
  const multiplayer = Boolean(state?.gameId);

  playerCount.textContent = active ? String(state.players.length).padStart(2, "0") : "—";
  gameStatus.textContent = active
    ? `${state.players.length} joueurs · ${multiplayer ? "partie synchronisée" : "partie active"}`
    : "Aucune partie active";
  document.querySelector("#activity-scope").lastChild.textContent = multiplayer ? "Synchronisé" : "Locale";
  document.querySelector("#hub-chat-panel").hidden = !multiplayer;
  document.querySelector("#hub-chat-form").hidden =
    !multiplayer || isSpectatorGame(state?.gameId) || state.status === "finished";
  document.querySelector("#hub-chat-text").disabled = isSpectatorGame(state?.gameId);
  renderHubChat(hubChatMessages);
  const recent = active
    ? [
        ...state.boardLog,
        ...state.history.map((item) => ({
          text: `${playerName(item.from)} → ${playerName(item.to)} · ${formatMoney(item.amount)}${item.description ? ` · ${item.description}` : ""}`,
          time: item.time,
          timestamp: item.timestamp || 0,
        })),
      ].sort((a, b) => b.timestamp - a.timestamp)
    : [];
  lastActivity.textContent = recent.length ? recent[0].time : "—";
  activityList.replaceChildren();

  if (!recent.length) {
    const empty = document.createElement("li");
    empty.className = "activity-empty";
    empty.textContent = "Aucune activité pour le moment. Créez une partie pour commencer.";
    activityList.append(empty);
    return;
  }

  recent.slice(0, 4).forEach((event) => {
    const item = document.createElement("li");
    const icon = document.createElement("span");
    icon.className = "activity-bullet";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "↗";
    const text = document.createElement("span");
    text.className = "activity-text";
    text.textContent = escapeText(event.text);
    const time = document.createElement("time");
    time.textContent = event.time;
    item.append(icon, text, time);
    activityList.append(item);
  });
}

function renderHubChat(messages) {
  const list = document.querySelector("#hub-chat-messages");
  if (!list) return;
  list.replaceChildren();
  messages.slice(-50).forEach((item) => appendHubChatMessage(item));
}

function appendHubChatMessage(item) {
  const list = document.querySelector("#hub-chat-messages");
  if (!list || [...list.children].some((row) => row.dataset.messageId === item.id)) return;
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

function renderBank() {
  const hasGame = Boolean(state);
  setupScreen.hidden = hasGame;
  bankGameScreen.hidden = !hasGame;
  if (!hasGame) return;

  document.querySelector("#player-count").textContent = String(state.players.length);
  document.querySelector("#history-count").textContent = String(state.history.length);
  renderBankPlayers();
  renderBankSelects();
  renderBankHistory();
}

function renderBankPlayers() {
  const list = document.querySelector("#players-list");
  list.replaceChildren();
  state.players.forEach((player, index) => {
    const card = document.createElement("div");
    card.className = "player-card";
    const identity = document.createElement("div");
    identity.className = "player-identity";
    const avatar = document.createElement("span");
    avatar.className = "player-avatar";
    avatar.textContent = player.name.trim().charAt(0).toLocaleUpperCase("fr-FR");
    const details = document.createElement("div");
    details.style.minWidth = "0";
    const name = document.createElement("div");
    name.className = "player-name";
    name.textContent = player.name;
    const label = document.createElement("div");
    label.className = "player-label";
    label.textContent = `Joueur ${String(index + 1).padStart(2, "0")}${state.activePlayer === index ? " · À vous" : ""}`;
    details.append(name, label);
    identity.append(avatar, details);

    const balance = document.createElement("span");
    balance.className = `player-balance${player.balance < 0 ? " negative" : ""}`;
    balance.textContent = formatMoney(player.balance);
    card.append(identity, balance);
    list.append(card);
  });
}

function renderBankSelects() {
  const selectedPayer = payerSelect.value;
  const selectedReceiver = receiverSelect.value;
  payerSelect.replaceChildren();
  if (!state.gameId) payerSelect.add(new Option("Banque", BANK_ID));
  receiverSelect.replaceChildren(new Option("Banque", BANK_ID));
  const sessionPlayer = state.gameId ? getMultiplayerSession(state.gameId)?.playerId : null;
  state.players.forEach((player) => {
    if (!state.gameId || (sessionPlayer && player.id === sessionPlayer))
      payerSelect.add(new Option(player.name, player.id));
    receiverSelect.add(new Option(player.name, player.id));
  });
  payerSelect.value = [...payerSelect.options].some((option) => option.value === selectedPayer)
    ? selectedPayer
    : payerSelect.options[0]?.value || "";
  receiverSelect.value = state.players.some((player) => player.id === selectedReceiver)
    ? selectedReceiver
    : state.players[0].id;
  updateTransferOptions();
}

function updateTransferOptions() {
  [...receiverSelect.options].forEach((option) => {
    option.disabled = option.value !== BANK_ID && option.value === payerSelect.value;
  });
  if (receiverSelect.value === payerSelect.value && payerSelect.value !== BANK_ID)
    receiverSelect.value = BANK_ID;
}

function renderBankHistory() {
  const list = document.querySelector("#history-list");
  const empty = document.querySelector("#empty-history");
  const undoButton = document.querySelector("#undo-button");
  list.replaceChildren();
  [...state.history]
    .reverse()
    .slice(0, 20)
    .forEach((transaction) => {
      const item = document.createElement("li");
      item.className = "history-item";
      const symbol = document.createElement("span");
      symbol.className = `history-symbol${transaction.to === BANK_ID ? " to-bank" : ""}`;
      symbol.textContent = transaction.from === BANK_ID ? "↗" : transaction.to === BANK_ID ? "↘" : "↔";
      symbol.setAttribute("aria-hidden", "true");
      const copy = document.createElement("div");
      copy.className = "history-copy";
      const title = document.createElement("p");
      title.className = "history-title";
      title.textContent =
        transaction.metadata && transaction.metadata.action === "account-transfer"
          ? `Virement interne · ${playerName(transaction.metadata.playerId)}`
          : `${playerName(transaction.from)} → ${playerName(transaction.to)}`;
      const description = document.createElement("p");
      description.className = "history-description";
      description.textContent = transaction.description || transaction.time;
      copy.append(title, description);
      const amount = document.createElement("span");
      amount.className = `history-amount${transaction.to === BANK_ID ? " negative" : ""}`;
      amount.textContent = `${transaction.to === BANK_ID ? "−" : "+"}${formatMoney(transaction.amount)}`;
      item.append(symbol, copy, amount);
      list.append(item);
    });
  empty.hidden = state.history.length > 0;
  undoButton.disabled = state.history.length === 0 || Boolean(state.gameId);
}

function renderBoard() {
  const empty = document.querySelector("#board-empty");
  const content = document.querySelector("#board-content");
  empty.hidden = Boolean(state);
  content.hidden = !state;
  if (!state) return;

  const activePlayer = state.players[state.activePlayer];
  document.querySelector("#active-player-name").textContent = activePlayer.name;
  document.querySelector("#board-turn-label").textContent =
    `TOUR ${state.boardLog.length + state.history.length + 1}`;
  const sessionPlayer = state.gameId ? getMultiplayerSession(state.gameId)?.playerId : null;
  document.querySelector("#roll-dice-button").disabled =
    isSpectatorGame(state.gameId) ||
    Boolean(activePlayer.isBot) ||
    state.status === "finished" ||
    (Boolean(state.gameId) && activePlayer.id !== sessionPlayer);
  renderBoardTiles();
  renderBoardPlayers();
}

function renderBoardTiles() {
  const grid = document.querySelector("#board-grid");
  grid.replaceChildren();
  const specialTiles = new Set([0, 10, 20, 30]);
  BOARD_TILES.forEach((name, index) => {
    const tile = document.createElement("div");
    tile.className = `board-tile${specialTiles.has(index) ? " board-tile-special" : ""}${index === 0 ? " board-tile-start" : ""}`;
    const number = document.createElement("span");
    number.className = "tile-number";
    number.textContent = String(index + 1).padStart(2, "0");
    const label = document.createElement("span");
    label.className = "tile-name";
    label.textContent = name;
    tile.append(number, label);

    const owners = state.owners || {};
    const property = PROPERTIES.find((item) => item.tile === index);
    if (property && owners[property.id]) {
      const owner = document.createElement("span");
      owner.className = "tile-owner";
      owner.textContent = playerName(owners[property.id]);
      tile.append(owner);
    }
    state.players.forEach((player) => {
      if ((state.positions[player.id] || 0) === index) {
        const pawn = document.createElement("span");
        pawn.className = "tile-pawn";
        pawn.textContent = player.name.charAt(0).toLocaleUpperCase("fr-FR");
        pawn.title = player.name;
        tile.append(pawn);
      }
    });
    grid.append(tile);
  });
}

function renderBoardPlayers() {
  const list = document.querySelector("#board-players");
  list.replaceChildren();
  state.players.forEach((player, index) => {
    const row = document.createElement("div");
    row.className = `board-player-row${index === state.activePlayer ? " is-active" : ""}`;
    const pawn = document.createElement("span");
    pawn.className = "mini-pawn";
    pawn.textContent = player.name.charAt(0).toLocaleUpperCase("fr-FR");
    const name = document.createElement("span");
    name.className = "board-player-name";
    name.textContent = player.name;
    const position = document.createElement("span");
    position.className = "board-player-position";
    position.textContent = BOARD_TILES[state.positions[player.id] || 0];
    row.append(pawn, name, position);
    list.append(row);
  });
}

function rollDice() {
  if (!state) return;
  const player = state.players[state.activePlayer];
  const first = Math.floor(Math.random() * 6) + 1;
  const second = Math.floor(Math.random() * 6) + 1;
  const total = first + second;
  let position = state.positions[player.id] || 0;
  const oldPosition = position;
  let sentToJail = false;
  let message = `${player.name} avance de ${total} cases.`;

  if (first === second) {
    state.doubles[player.id] = (state.doubles[player.id] || 0) + 1;
    if (state.doubles[player.id] >= 3) {
      position = 10;
      state.doubles[player.id] = 0;
      sentToJail = true;
      message = `Trois doubles de suite : ${player.name} va en prison.`;
    } else {
      message += " Double ! Rejouez.";
    }
  } else {
    state.doubles[player.id] = 0;
  }

  if (sentToJail) {
    state.positions[player.id] = position;
  } else {
    position = (position + total) % BOARD_TILES.length;
    if (position < oldPosition) {
      recordTransaction(BANK_ID, player.id, 200, "Passage par la case Départ");
      message += " Passage par la case Départ : +200 M.";
    }
    if (position === 30) {
      position = 10;
      sentToJail = true;
      message += " Direction la caserne.";
    }
    state.positions[player.id] = position;
  }

  if (sentToJail || first !== second) {
    state.activePlayer = (state.activePlayer + 1) % state.players.length;
    state.turnNumber = (Number(state.turnNumber) || 0) + 1;
  }
  addActivity(`${player.name} lance ${first} et ${second} · ${message}`);
  document.querySelector("#die-one").textContent = String(first);
  document.querySelector("#die-two").textContent = String(second);
  document.querySelector("#dice-result").textContent = message;
  saveGame();
  renderAll();
}

function activePlayer() {
  return state ? state.players[state.activePlayer] : null;
}

function isStreet(property) {
  return !property.type || property.type === "street";
}

function propertyGroupOwned(property) {
  if (!state) return false;
  const ownerId = state.owners[property.id];
  if (!ownerId) return false;
  return PROPERTIES.filter((item) => item.group === property.group).every(
    (item) => state.owners[item.id] === ownerId
  );
}

function propertyBuildingCount() {
  return Object.values(state.buildings || {}).reduce(
    (total, item) => ({
      houses: total.houses + (item.houses || 0),
      hotels: total.hotels + (item.hotel ? 1 : 0),
    }),
    { houses: 0, hotels: 0 }
  );
}

function renderProperties() {
  const empty = document.querySelector("#properties-empty");
  if (!state) {
    document.querySelector("#owned-property-count").textContent = "0";
    document.querySelector("#property-value-total").textContent = "0 M";
    document.querySelector("#properties-list").replaceChildren();
    empty.hidden = false;
    return;
  }

  empty.hidden = true;
  const list = document.querySelector("#properties-list");
  list.replaceChildren();
  const owners = state.owners || {};
  const buildings = state.buildings || {};
  let ownedCount = 0;
  let ownedValue = 0;

  PROPERTIES.forEach((property) => {
    const ownerId = owners[property.id];
    const owner = playerById(ownerId);
    const building = buildings[property.id] || { houses: 0, hotel: false };
    if (owner) {
      ownedCount += 1;
      ownedValue += property.price;
    }

    const card = document.createElement("article");
    card.className = "property-card panel";
    const strip = document.createElement("div");
    strip.className = `property-color ${property.color}`;
    const body = document.createElement("div");
    body.className = "property-card-body";
    const group = document.createElement("span");
    group.className = "property-group";
    group.textContent = property.group;
    const name = document.createElement("h3");
    name.textContent = property.name;
    const installment = state.installments?.[property.id];
    const status = document.createElement("p");
    status.className = `property-status${owner ? " owned" : ""}`;
    status.textContent = owner
      ? `Appartient à ${owner.name}`
      : installment
        ? `Paiement en cours par ${playerById(installment.playerId)?.name || "un joueur"}`
        : "Disponible à l'achat";
    const details = document.createElement("div");
    details.className = "property-details";
    const price = document.createElement("span");
    price.innerHTML = `<span>Prix</span><strong>${formatMoney(property.price)}</strong>`;
    const buildingLabel = document.createElement("span");
    buildingLabel.innerHTML = `<span>Constructions</span><strong>${!isStreet(property) ? "Sans construction" : building.hotel ? "1 hôtel" : `${building.houses} maison${building.houses > 1 ? "s" : ""}`}</strong>`;
    details.append(price, buildingLabel);
    const action = document.createElement("button");
    action.className = owner ? "quiet-button property-action" : "primary-button property-action";
    action.type = "button";
    action.dataset.propertyId = property.id;
    if (!owner) {
      if (installment) {
        action.className = "quiet-button property-action";
        action.textContent = "Réservée pendant le paiement";
        action.disabled = true;
      } else {
        action.dataset.propertyAction = "buy";
        action.innerHTML = `Acheter <span>${formatMoney(property.price)}</span>`;
        if (state.gameId && activePlayer().id !== getMultiplayerSession(state.gameId)?.playerId)
          action.disabled = true;
      }
    } else if (
      owner.id === activePlayer().id &&
      isStreet(property) &&
      propertyGroupOwned(property) &&
      !building.hotel
    ) {
      const group = PROPERTIES.filter((item) => item.group === property.group);
      const levels = group.map((item) => {
        const current = buildings[item.id] || { houses: 0, hotel: false };
        return current.hotel ? 5 : current.houses;
      });
      const minimumLevel = Math.min(...levels);
      const hotelReady = building.houses === 4 && levels.every((level) => level >= 4);
      if (hotelReady) {
        action.dataset.propertyAction = "build";
        action.textContent = `Construire un hôtel · ${formatMoney(property.houseCost)}`;
      } else if (building.houses < 4 && building.houses === minimumLevel) {
        action.dataset.propertyAction = "build";
        action.textContent = `Ajouter une maison · ${formatMoney(property.houseCost)}`;
      } else {
        action.textContent =
          building.houses === 4 ? "Équilibrez le groupe" : "Construisez sur les autres rues";
        action.disabled = true;
      }
    } else if (owner.id === activePlayer().id && isStreet(property) && !propertyGroupOwned(property)) {
      action.textContent = "Complétez le groupe";
      action.disabled = true;
    } else {
      action.textContent = owner.id === activePlayer().id ? "Votre propriété" : `Joueur : ${owner.name}`;
      action.disabled = true;
    }
    if (isSpectatorGame(state.gameId)) action.disabled = true;
    body.append(group, name, status, details, action);
    card.append(strip, body);
    list.append(card);
  });

  document.querySelector("#owned-property-count").textContent = String(ownedCount);
  document.querySelector("#property-value-total").textContent = formatMoney(ownedValue);
}

function purchaseProperty(propertyId) {
  if (!state) {
    showStatus("Créez une partie dans CITADELLE Banque avant d'acheter.");
    navigateTo("bank");
    return;
  }
  const property = PROPERTIES.find((item) => item.id === propertyId);
  if (!property || state.owners[propertyId]) return;
  const installment = state.installments?.[propertyId];
  if (installment) {
    showStatus(
      `Cette propriété est réservée à ${playerById(installment.playerId)?.name || "un joueur"} pendant son paiement.`
    );
    return;
  }
  const player = activePlayer();
  if (state.gameId && player.id !== getMultiplayerSession(state.gameId)?.playerId) {
    showStatus("Seul le joueur actif peut acheter une propriété pendant son tour.");
    return;
  }
  if (player.balance < property.price) {
    showStatus(`${player.name} n'a pas assez de fonds de jeu pour cet achat.`);
    return;
  }
  recordTransaction(player.id, BANK_ID, property.price, `Achat · ${property.name}`, {
    action: "property-purchase",
    propertyId,
  });
  state.owners[propertyId] = player.id;
  saveGame();
  clearStatus();
  renderAll();
}

function buildProperty(propertyId) {
  if (!state) return;
  const property = PROPERTIES.find((item) => item.id === propertyId);
  if (
    !property ||
    !isStreet(property) ||
    state.owners[propertyId] !== activePlayer().id ||
    !propertyGroupOwned(property)
  )
    return;
  const building = state.buildings[propertyId] || { houses: 0, hotel: false };
  const previousBuilding = state.buildings[propertyId]
    ? { ...state.buildings[propertyId] }
    : { houses: 0, hotel: false };
  if (building.hotel) return;
  const player = activePlayer();
  if (player.balance < property.houseCost) {
    showStatus(`${player.name} n'a pas assez de fonds de jeu pour construire.`);
    return;
  }

  const group = PROPERTIES.filter((item) => item.group === property.group);
  const levels = group.map((item) => {
    const current = state.buildings[item.id] || { houses: 0, hotel: false };
    return current.hotel ? 5 : current.houses;
  });
  const minimumLevel = Math.min(...levels);
  const hotelReady = building.houses === 4 && levels.every((level) => level >= 4);

  if (building.houses < 4) {
    if (building.houses !== minimumLevel) {
      showStatus("Respectez la règle de construction équilibrée du groupe.");
      return;
    }
    if (propertyBuildingCount().houses >= 32) {
      showStatus("La banque n'a plus de maisons disponibles dans cette partie.");
      return;
    }
    building.houses += 1;
  } else {
    if (!hotelReady) {
      showStatus("Construisez quatre maisons sur chaque rue du groupe avant l'hôtel.");
      return;
    }
    if (propertyBuildingCount().hotels >= 12) {
      showStatus("Aucun hôtel n'est disponible dans cette partie.");
      return;
    }
    building.hotel = true;
    building.houses = 0;
  }
  state.buildings[propertyId] = building;
  recordTransaction(player.id, BANK_ID, property.houseCost, `Construction · ${property.name}`, {
    action: "property-build",
    propertyId,
    previousBuilding,
  });
  saveGame();
  clearStatus();
  renderAll();
}

function renderTravel() {
  const list = document.querySelector("#travel-list");
  list.replaceChildren();
  TRAVEL_OFFERS.forEach((offer) => {
    const card = document.createElement("article");
    card.className = "travel-card panel";
    const image = document.createElement("div");
    image.className = `travel-art ${offer.tone}`;
    const tag = document.createElement("span");
    tag.className = "travel-tag";
    tag.textContent = offer.tag;
    image.append(tag);
    const body = document.createElement("div");
    body.className = "travel-card-body";
    const place = document.createElement("span");
    place.className = "travel-place";
    place.textContent = offer.place;
    const title = document.createElement("h2");
    title.textContent = offer.title;
    const meta = document.createElement("p");
    meta.textContent = `${offer.nights} nuit${offer.nights > 1 ? "s" : ""} · séjour fictif`;
    const footer = document.createElement("div");
    footer.className = "travel-card-footer";
    const price = document.createElement("strong");
    price.textContent = `${formatMoney(offer.price)} / séjour`;
    const button = document.createElement("button");
    button.className = "quiet-button";
    button.type = "button";
    button.dataset.travelId = offer.id;
    button.textContent = "Découvrir →";
    footer.append(price, button);
    body.append(place, title, meta, footer);
    card.append(image, body);
    list.append(card);
  });
}

function renderAuthority() {
  const playerSelect = document.querySelector("#declaration-player");
  const selected = playerSelect.value;
  playerSelect.replaceChildren();
  if (!state) {
    playerSelect.add(new Option("Créez d'abord une partie", ""));
    playerSelect.disabled = true;
  } else {
    playerSelect.disabled = false;
    state.players.forEach((player) => playerSelect.add(new Option(player.name, player.id)));
    if (state.players.some((player) => player.id === selected)) playerSelect.value = selected;
  }

  const list = document.querySelector("#cases-list");
  list.replaceChildren();
  declarationCases.forEach((item) => {
    const card = document.createElement("article");
    card.className = "case-row";
    const icon = document.createElement("span");
    icon.className = "case-icon";
    icon.textContent = "⚖";
    const copy = document.createElement("div");
    copy.className = "case-copy";
    const title = document.createElement("strong");
    title.textContent = `${item.market} · ${item.playerName}`;
    const details = document.createElement("p");
    details.textContent = item.details;
    const ref = document.createElement("span");
    ref.textContent = `${item.reference} · ${item.date}`;
    copy.append(title, details, ref);
    const badge = document.createElement("span");
    badge.className = "case-status";
    badge.textContent = item.status;
    card.append(icon, copy, badge);
    list.append(card);
  });
  document.querySelector("#case-count").textContent = String(declarationCases.length);
  document.querySelector("#empty-cases").hidden = declarationCases.length > 0;
}

function renderPay() {
  const playerSelect = document.querySelector("#pay-player");
  const selectedPlayer = playerSelect.value;
  playerSelect.replaceChildren();
  if (!state) {
    playerSelect.add(new Option("Créez d'abord une partie", ""));
    playerSelect.disabled = true;
  } else {
    const sessionPlayer = state.gameId ? getMultiplayerSession(state.gameId)?.playerId : null;
    playerSelect.disabled = Boolean(state.gameId);
    state.players
      .filter((player) => !state.gameId || (sessionPlayer && player.id === sessionPlayer))
      .forEach((player) =>
        playerSelect.add(new Option(`${player.name} · ${formatMoney(player.balance)}`, player.id))
      );
    if (state.players.some((player) => player.id === selectedPlayer)) playerSelect.value = selectedPlayer;
    else playerSelect.value = sessionPlayer || activePlayer().id;
  }

  const selectedItem = payItemSelect.value;
  payItemSelect.replaceChildren();
  payItemSelect.add(new Option("Choisir un achat fictif", ""));
  PROPERTIES.forEach((property) => {
    if (!state || (!state.owners[property.id] && !state.installments?.[property.id])) {
      payItemSelect.add(
        new Option(`${property.name} · ${formatMoney(property.price)}`, `property:${property.id}`)
      );
    }
  });
  TRAVEL_OFFERS.forEach((offer) =>
    payItemSelect.add(new Option(`${offer.title} · ${formatMoney(offer.price)}`, `travel:${offer.id}`))
  );
  if ([...payItemSelect.options].some((option) => option.value === selectedItem))
    payItemSelect.value = selectedItem;
  updatePayTotal();
}

function payItemDetails(value) {
  const [type, id] = value.split(":");
  if (type === "property") {
    const property = PROPERTIES.find((item) => item.id === id);
    return property ? { type, id, label: property.name, price: property.price } : null;
  }
  if (type === "travel") {
    const offer = TRAVEL_OFFERS.find((item) => item.id === id);
    return offer ? { type, id, label: offer.title, price: offer.price } : null;
  }
  return null;
}

function updatePayTotal() {
  const item = payItemDetails(payItemSelect.value);
  document.querySelector("#pay-total").textContent = item ? formatMoney(item.price) : "0 M";
}

function renderAdmin() {
  document.querySelector("#admin-player-count").textContent = state ? String(state.players.length) : "0";
  document.querySelector("#admin-transaction-count").textContent = state ? String(state.history.length) : "0";
  document.querySelector("#admin-case-count").textContent = String(declarationCases.length);
  renderAdminDashboard();
  renderAdminPlayers();
  renderAdminGames();
  renderAdminSettings();
  renderAdminApps();
}

const ADMIN_SETTINGS_KEY = "citadelle-admin-settings-v1";
const ADMIN_APPS_KEY = "citadelle-admin-apps-v1";

function loadAdminSettings() {
  try {
    return {
      maintenance: false,
      notifications: true,
      spectator: false,
      ...JSON.parse(localStorage.getItem(ADMIN_SETTINGS_KEY) || "{}"),
    };
  } catch {
    return { maintenance: false, notifications: true, spectator: false };
  }
}

function saveAdminSettings(settings) {
  localStorage.setItem(ADMIN_SETTINGS_KEY, JSON.stringify(settings));
}

function loadAdminApps() {
  try {
    return JSON.parse(localStorage.getItem(ADMIN_APPS_KEY) || "{}");
  } catch {
    return {};
  }
}

function renderAdminDashboard() {
  const serviceList = document.querySelector("#admin-service-list");
  serviceList.replaceChildren();
  [
    ["Hub CITADELLE", "Interface principale", true],
    ["Banque & plateau", "Modules de jeu", true],
    ["Voyages & Pay", "Services simulés", true],
    ["Parties multijoueur", "Synchronisation configurée", Boolean(state?.gameId)],
  ].forEach(([name, detail, active]) => {
    const row = document.createElement("div");
    row.className = "service-row";
    const indicator = document.createElement("span");
    indicator.className = "service-indicator";
    if (!active) indicator.style.background = "#c8b994";
    const title = document.createElement("strong");
    title.textContent = name;
    const description = document.createElement("span");
    description.textContent = active ? detail : "Disponible hors ligne";
    row.append(indicator, title, description);
    serviceList.append(row);
  });

  const activity = state?.history?.slice(-5).reverse() || [];
  const activityList = document.querySelector("#admin-activity-list");
  activityList.replaceChildren();
  if (!activity.length) {
    const item = document.createElement("li");
    item.innerHTML =
      '<span class="activity-symbol">i</span><span class="activity-copy"><strong>Aucune activité</strong><span>Les opérations apparaîtront ici.</span></span>';
    activityList.append(item);
  } else {
    activity.forEach((entry) => {
      const item = document.createElement("li");
      const symbol = document.createElement("span");
      symbol.className = "activity-symbol";
      symbol.textContent = "↗";
      const copy = document.createElement("span");
      copy.className = "activity-copy";
      const title = document.createElement("strong");
      title.textContent = entry.description || "Opération fictive";
      const detail = document.createElement("span");
      detail.textContent = `${entry.payerName || "Banque"} → ${entry.receiverName || "Joueur"} · ${formatMoney(entry.amount || 0)}`;
      copy.append(title, detail);
      item.append(symbol, copy);
      activityList.append(item);
    });
  }
}

function renderAdminPlayers() {
  const list = document.querySelector("#admin-player-list");
  const empty = document.querySelector("#admin-empty-player");
  list.replaceChildren();
  if (!state?.players?.length) {
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  state.players.forEach((player, index) => {
    const row = document.createElement("tr");
    const playerCell = document.createElement("td");
    const identity = document.createElement("div");
    identity.className = "admin-player-cell";
    const avatar = document.createElement("span");
    avatar.className = "player-avatar";
    avatar.textContent = player.name.slice(0, 1).toLocaleUpperCase("fr-FR");
    const name = document.createElement("strong");
    name.textContent = player.name;
    identity.append(avatar, name);
    playerCell.append(identity);

    const status = document.createElement("td");
    status.innerHTML = '<span class="admin-status">Actif</span>';
    const balance = document.createElement("td");
    balance.textContent = formatMoney(player.balance);
    const position = document.createElement("td");
    position.textContent = `Case ${(state.positions?.[player.id] || 0) + 1}`;
    const action = document.createElement("td");
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "admin-table-action danger";
    remove.textContent = "Retirer";
    remove.dataset.adminRemovePlayer = player.id;
    action.append(remove);
    row.append(playerCell, status, balance, position, action);
    list.append(row);
  });
}

function renderAdminGames() {
  const list = document.querySelector("#admin-game-list");
  list.replaceChildren();
  if (!state) {
    const empty = document.createElement("p");
    empty.className = "admin-empty";
    empty.textContent = "Aucune partie active.";
    list.append(empty);
    return;
  }

  const card = document.createElement("article");
  card.className = "admin-game-card";
  card.innerHTML = '<div class="game-state-icon">♟</div>';
  const identity = document.createElement("div");
  identity.innerHTML = "<strong>Partie locale CITADELLE</strong>";
  const code = document.createElement("small");
  code.textContent = state.gameId ? `Instance ${state.gameId.slice(0, 8)}` : "Instance locale";
  identity.append(code);
  const playerCount = document.createElement("div");
  playerCount.innerHTML = `<strong>${state.players.length}</strong><small>joueurs</small>`;
  const turn = document.createElement("div");
  turn.innerHTML = `<strong>Tour ${(state.turnNumber || 0) + 1}</strong><small>${state.status || "active"}</small>`;
  const operations = document.createElement("div");
  operations.innerHTML = `<strong>${state.history.length}</strong><small>opérations</small>`;
  const actions = document.createElement("div");
  actions.className = "admin-game-actions";
  const open = document.createElement("button");
  open.type = "button";
  open.className = "admin-table-action";
  open.dataset.view = "bank";
  open.textContent = "Ouvrir";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "admin-table-action danger";
  close.textContent = "Clôturer";
  close.dataset.adminCloseGame = "true";
  actions.append(open, close);
  card.append(identity, playerCount, turn, operations, actions);
  list.prepend(card);
}

function renderAdminSettings() {
  const settings = loadAdminSettings();
  document.querySelector("#admin-setting-maintenance").checked = settings.maintenance;
  document.querySelector("#admin-setting-notifications").checked = settings.notifications;
  document.querySelector("#admin-setting-spectator").checked = settings.spectator;
  document.querySelector("#admin-storage-game").textContent = state
    ? state.gameId
      ? state.gameId.slice(0, 8)
      : "Locale"
    : "Aucune";
  document.querySelector("#admin-storage-cases").textContent = String(declarationCases.length);
  document.querySelector("#admin-storage-history").textContent = `${state?.history?.length || 0} opérations`;
}

function renderAdminApps() {
  const enabled = loadAdminApps();
  const apps = [
    ["♟", "Hub CITADELLE", "Accueil et navigation", "hub"],
    ["M", "Banque", "Comptes et transactions", "banque"],
    ["♟", "Plateau", "Déplacements et tours", "plateau"],
    ["⌂", "Propriétés", "Patrimoine immobilier", "proprietes"],
    ["✦", "Voyages", "Catalogue de séjours", "voyages"],
    ["⚖", "Déclaration", "Dossiers de réglementation", "declaration"],
    ["↗", "CITADELLE Pay", "Paiements simulés", "pay"],
  ];
  const list = document.querySelector("#admin-app-list");
  list.replaceChildren();
  apps.forEach(([icon, name, detail, id]) => {
    const row = document.createElement("article");
    row.className = "admin-app-row";
    const isEnabled = enabled[id] !== false;
    row.innerHTML = `<span class="admin-app-icon">${icon}</span><div><strong>${name}</strong><br><small>${detail}</small></div><span class="admin-app-status">${isEnabled ? "● Actif" : "○ Désactivé"}</span>`;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "admin-table-action";
    button.textContent = isEnabled ? "Désactiver" : "Activer";
    button.dataset.adminApp = id;
    row.append(button);
    list.append(row);
  });
}

document.querySelectorAll("[data-admin-tab]").forEach((button) => {
  button.addEventListener("click", () => {
    document
      .querySelectorAll("[data-admin-tab]")
      .forEach((tab) => tab.classList.toggle("active", tab === button));
    document.querySelectorAll("[data-admin-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.adminPanel !== button.dataset.adminTab;
    });
  });
});

document.querySelector("#admin-add-player").addEventListener("click", () => {
  if (!state) {
    showStatus("Lancez une partie dans la Banque avant d'ajouter un joueur.");
    navigateTo("bank");
    return;
  }
  if (state.players.length >= MAX_PLAYERS) {
    showStatus(`Une partie ne peut pas dépasser ${MAX_PLAYERS} joueurs.`);
    return;
  }
  const name = window.prompt("Nom du nouveau joueur");
  if (!name?.trim()) return;
  const cleanName = name.trim();
  if (
    state.players.some(
      (player) => player.name.toLocaleLowerCase("fr-FR") === cleanName.toLocaleLowerCase("fr-FR")
    )
  ) {
    showStatus("Ce nom de joueur existe déjà.");
    return;
  }
  const id = `player-${Date.now().toString(36)}`;
  state.players.push({ id, name: cleanName, balance: state.startingBalance || 1500 });
  state.positions[id] = 0;
  saveGame();
  renderAll();
  showStatus(`${cleanName} a été ajouté à la partie.`);
});

document.addEventListener("click", (event) => {
  const removeButton = event.target.closest("[data-admin-remove-player]");
  if (removeButton) {
    if (!state || state.players.length <= 2) {
      showStatus("Une partie doit conserver au moins deux joueurs.");
      return;
    }
    const playerId = removeButton.dataset.adminRemovePlayer;
    const player = state.players.find((item) => item.id === playerId);
    if (!player || !window.confirm(`Retirer ${player.name} de la partie ?`)) return;
    state.players = state.players.filter((item) => item.id !== playerId);
    delete state.positions[playerId];
    if (state.activePlayer >= state.players.length) state.activePlayer = 0;
    saveGame();
    renderAll();
    showStatus(`${player.name} a été retiré de la partie.`);
  }

  const closeButton = event.target.closest("[data-admin-close-game]");
  if (closeButton) {
    if (!state || !window.confirm("Clôturer la partie locale ?")) return;
    state.status = "finished";
    state.finishedAt = Date.now();
    saveGame();
    renderAll();
    showStatus("La partie a été clôturée.");
  }

  const appButton = event.target.closest("[data-admin-app]");
  if (appButton) {
    const apps = loadAdminApps();
    const id = appButton.dataset.adminApp;
    apps[id] = apps[id] === false ? true : false;
    localStorage.setItem(ADMIN_APPS_KEY, JSON.stringify(apps));
    renderAdminApps();
  }
});

document.querySelector("#admin-new-game").addEventListener("click", () => {
  navigateTo("bank");
  window.location.hash = "bank";
});

document.querySelector("#admin-save-settings").addEventListener("click", () => {
  saveAdminSettings({
    maintenance: document.querySelector("#admin-setting-maintenance").checked,
    notifications: document.querySelector("#admin-setting-notifications").checked,
    spectator: document.querySelector("#admin-setting-spectator").checked,
  });
  showStatus("Les paramètres administrateur ont été enregistrés.");
});

document.querySelector("#admin-reset-data").addEventListener("click", () => {
  if (!window.confirm("Réinitialiser les données locales de la partie et des dossiers ?")) return;
  localStorage.removeItem(getGameStorageKey(STORAGE_KEY, getActiveGameId()));
  localStorage.removeItem(getGameStorageKey(CASES_STORAGE_KEY));
  localStorage.removeItem(ADMIN_SETTINGS_KEY);
  localStorage.removeItem(ADMIN_APPS_KEY);
  state = null;
  declarationCases = [];
  setupPlayers.replaceChildren();
  makeSetupPlayer("Joueur 1", false);
  makeSetupPlayer("Joueur 2", false);
  renderAll();
  showStatus("Les données locales ont été réinitialisées.");
});
let adminSecret = "";

function setAdminMessage(message) {
  document.querySelector("#admin-message").textContent = message;
}

async function loadAdminInstances() {
  if (!adminSecret) return;
  setAdminMessage("");
  try {
    const response = await fetch("/api/admin/instances", {
      headers: { Authorization: `Bearer ${adminSecret}` },
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Accès administrateur refusé.");
    renderAdminInstances(Array.isArray(data.instances) ? data.instances : []);
  } catch (error) {
    document.querySelector("#admin-instance-count").textContent = "—";
    document.querySelector("#admin-instance-foot").textContent = "Connexion impossible";
    setAdminMessage(error.message);
  }
}

function formatAdminDate(value) {
  if (!value) return "Jamais";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Inconnue" : date.toLocaleString("fr-FR");
}

function renderAdminInstances(instances) {
  const list = document.querySelector("#admin-instance-list");
  list.replaceChildren();
  document.querySelector("#admin-instance-count").textContent = String(instances.length);
  document.querySelector("#admin-instance-foot").textContent = "Instances remontées";
  document.querySelector("#admin-environment-title").textContent = "Supervision active";
  document.querySelector("#admin-environment-detail").textContent =
    "Les commandes sont envoyées à l’environnement distant configuré.";
  document.querySelector("#admin-mode").textContent = "EN LIGNE";

  if (!instances.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 5;
    cell.className = "admin-empty";
    cell.textContent = "Aucune instance multijoueur.";
    row.append(cell);
    list.append(row);
    return;
  }

  instances.forEach((instance) => {
    const row = document.createElement("tr");
    const code = document.createElement("td");
    code.textContent = instance.code || instance.gameId;
    const status = document.createElement("td");
    const statusLabel = document.createElement("span");
    statusLabel.className = `admin-status ${instance.status || ""}`;
    statusLabel.textContent = instance.status || "inconnu";
    status.append(statusLabel);
    const players = document.createElement("td");
    players.textContent = String(instance.playerCount || 0);
    const updated = document.createElement("td");
    updated.textContent = formatAdminDate(instance.updatedAt);
    const actions = document.createElement("td");
    actions.className = "admin-actions";
    const actionNames =
      instance.status === "running"
        ? [["pause", "Suspendre"]]
        : instance.status === "paused"
          ? [["resume", "Reprendre"]]
          : instance.status === "finished" || instance.lifecycle === "closed"
            ? [["archive", "Archiver"]]
            : [["close", "Clôturer"]];
    actionNames.forEach(([action, label]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `admin-action ${action === "close" ? "admin-action-danger" : ""}`;
      button.dataset.adminAction = action;
      button.dataset.gameId = instance.gameId;
      button.textContent = label;
      actions.append(button);
    });
    row.append(code, status, players, updated, actions);
    list.append(row);
  });
}

async function updateAdminInstance(gameId, action) {
  setAdminMessage("");
  try {
    const response = await fetch("/api/admin/instances", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminSecret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ gameId, action }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "La commande a échoué.");
    await loadAdminInstances();
  } catch (error) {
    setAdminMessage(error.message);
  }
}

document.addEventListener("click", (event) => {
  const target = event.target.closest("[data-view]");
  if (target) {
    event.preventDefault();
    navigateTo(target.dataset.view);
  }
});

document.querySelector("#admin-login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = document.querySelector("#admin-secret");
  adminSecret = input.value.trim();
  if (!adminSecret) {
    setAdminMessage("Saisissez la clé administrateur.");
    return;
  }
  await loadAdminInstances();
  if (adminSecret) {
    const consoleElement = document.querySelector("#admin-console");
    const loginElement = document.querySelector("#admin-login");
    if (consoleElement.hidden && document.querySelector("#admin-mode").textContent === "EN LIGNE") {
      loginElement.hidden = true;
      consoleElement.hidden = false;
      input.value = "";
    }
  }
});

document.querySelector("#admin-refresh").addEventListener("click", loadAdminInstances);

document.querySelector("#admin-logout").addEventListener("click", () => {
  adminSecret = "";
  document.querySelector("#admin-login").hidden = false;
  document.querySelector("#admin-console").hidden = true;
  document.querySelector("#admin-instance-count").textContent = "—";
  document.querySelector("#admin-instance-foot").textContent = "Accès non vérifié";
  document.querySelector("#admin-environment-title").textContent = "Accès administrateur";
  document.querySelector("#admin-environment-detail").textContent =
    "Une clé autorisée est nécessaire pour superviser les instances distantes.";
  document.querySelector("#admin-mode").textContent = "SÉCURISÉ";
  setAdminMessage("");
});

document.querySelector("#admin-instance-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-admin-action]");
  if (!button) return;
  const action = button.dataset.adminAction;
  if (action === "close" && !window.confirm("Clôturer définitivement cette partie ?")) return;
  if (action === "archive" && !window.confirm("Archiver cette partie clôturée ?")) return;
  button.disabled = true;
  await updateAdminInstance(button.dataset.gameId, action);
});

window.addEventListener("hashchange", () => {
  const view = window.location.hash.slice(1);
  if (VALID_VIEWS.includes(view) && view !== currentView) navigateTo(view);
});

document.querySelector("#add-setup-player").addEventListener("click", () => makeSetupPlayer());

setupForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const names = [...setupPlayers.querySelectorAll("input")]
    .map((input) => input.value.trim())
    .filter(Boolean);
  const uniqueNames = new Set(names.map((name) => name.toLocaleLowerCase("fr-FR")));
  const startingBalance = Number(startingBalanceInput.value);
  if (names.length < 2 || names.length > MAX_PLAYERS) {
    showStatus(`Une partie doit réunir entre 2 et ${MAX_PLAYERS} joueurs.`);
    return;
  }
  if (uniqueNames.size !== names.length) {
    showStatus("Chaque joueur doit avoir un nom différent.");
    return;
  }
  if (!Number.isSafeInteger(startingBalance) || startingBalance < 0 || startingBalance > MAX_AMOUNT) {
    showStatus("Choisissez un capital de départ valide.");
    return;
  }

  state = {
    players: names.map((name) => ({ id: crypto.randomUUID(), name, balance: startingBalance })),
    history: [],
    positions: {},
    activePlayer: 0,
    turnNumber: 0,
    doubles: {},
    owners: {},
    buildings: {},
    mortgages: {},
    installments: {},
    tradeOffers: [],
    boardLog: [],
  };
  state.players.forEach((player) => {
    state.positions[player.id] = 0;
  });
  saveGame();
  clearStatus();
  navigateTo("board");
});

payerSelect.addEventListener("change", updateTransferOptions);
receiverSelect.addEventListener("change", updateTransferOptions);

transactionForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const from = payerSelect.value;
  const to = receiverSelect.value;
  const amount = Number(document.querySelector("#transaction-amount").value);
  const description = document.querySelector("#transaction-description").value.trim();
  if (from === to) {
    showStatus("Choisissez deux comptes différents.");
    return;
  }
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_AMOUNT) {
    showStatus("Saisissez un montant fictif positif valide.");
    return;
  }
  if (from !== BANK_ID) {
    const payer = playerById(from);
    if (!payer) {
      showStatus("Le compte source est introuvable.");
      return;
    }
    if (payer.balance < amount) {
      showStatus(`${payer.name} n'a pas assez de fonds pour cette opération.`);
      return;
    }
  }
  const didRecord = recordTransaction(from, to, amount, description);
  if (!didRecord) {
    showStatus("L'opération n'a pas pu être enregistrée.");
    return;
  }
  transactionForm.reset();
  clearStatus();
  renderAll();
});

document.querySelector("#undo-button").addEventListener("click", () => {
  const transaction = state && state.history.pop();
  if (!transaction) return;
  const metadata = transaction.metadata || {};
  if (metadata.action === "account-transfer") {
    const player = playerById(metadata.playerId);
    const accountFields = { checking: "balance", savings: "savingsBalance", project: "projectBalance" };
    if (player && accountFields[metadata.fromAccount] && accountFields[metadata.toAccount]) {
      player[accountFields[metadata.fromAccount]] += transaction.amount;
      player[accountFields[metadata.toAccount]] -= transaction.amount;
    }
  } else {
    state.players.forEach((player) => {
      if (transaction.changes[player.id]) player.balance -= transaction.changes[player.id];
    });
  }
  if (metadata.action === "property-purchase") {
    delete state.owners[metadata.propertyId];
  } else if (metadata.action === "property-build") {
    state.buildings[metadata.propertyId] = metadata.previousBuilding;
  } else if (metadata.action === "property-trade") {
    state.owners[metadata.propertyId] = metadata.previousOwner;
    const offer = state.tradeOffers.find((item) => item.id === metadata.offerId);
    if (offer) {
      offer.status = "En attente";
      offer.history.push({
        status: offer.status,
        date: new Date().toLocaleString("fr-FR"),
        note: "Échange annulé",
      });
    }
    const counter = metadata.counterTo
      ? state.tradeOffers.find((item) => item.id === metadata.counterTo)
      : null;
    if (counter) {
      counter.status = "Contre-offre reçue";
      counter.history.push({
        status: counter.status,
        date: new Date().toLocaleString("fr-FR"),
        note: "Échange annulé",
      });
    }
  } else if (metadata.action === "property-mortgage") {
    delete state.mortgages[metadata.propertyId];
  } else if (metadata.action === "property-unmortgage") {
    state.mortgages[metadata.propertyId] = true;
  } else if (metadata.action === "property-installment") {
    if (metadata.previousPlan) state.installments[metadata.propertyId] = metadata.previousPlan;
    else delete state.installments[metadata.propertyId];
    if (metadata.previousOwner) state.owners[metadata.propertyId] = metadata.previousOwner;
    else delete state.owners[metadata.propertyId];
  }
  state.updatedAt = Date.now();
  saveGame();
  renderAll();
});

document.querySelector("#new-game-button").addEventListener("click", () => {
  if (state?.gameId) {
    showStatus("Une partie multijoueur ne peut pas être effacée depuis Banque. Quittez-la depuis le salon.");
    return;
  }
  if (!window.confirm("Terminer cette partie et effacer ses données locales ?")) return;
  state = null;
  saveGame();
  transactionForm.reset();
  renderAll();
});

document.querySelector("#roll-dice-button").addEventListener("click", rollDice);

propertiesList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-property-action]");
  if (!button) return;
  if (button.dataset.propertyAction === "buy") purchaseProperty(button.dataset.propertyId);
  else if (button.dataset.propertyAction === "build") buildProperty(button.dataset.propertyId);
});

document.querySelector("#travel-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-travel-id]");
  if (!button) return;
  const offer = TRAVEL_OFFERS.find((item) => item.id === button.dataset.travelId);
  if (!offer) return;
  navigateTo("pay");
  payItemSelect.value = `travel:${offer.id}`;
  updatePayTotal();
});

payItemSelect.addEventListener("change", updatePayTotal);

document.querySelector("#pay-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!state) {
    showStatus("Créez une partie dans CITADELLE Banque avant de payer.");
    return;
  }
  const playerId = document.querySelector("#pay-player").value;
  const item = payItemDetails(payItemSelect.value);
  const player = playerById(playerId);
  if (!player || !item) {
    showStatus("Choisissez un compte joueur et un achat fictif.");
    return;
  }
  if (state.gameId && player.id !== getMultiplayerSession(state.gameId)?.playerId) {
    showStatus("Un joueur ne peut régler qu'avec son propre compte.");
    return;
  }
  if (player.balance < item.price) {
    showStatus(`${player.name} n'a pas assez de fonds de jeu pour cet achat.`);
    return;
  }
  if (item.type === "property" && (state.owners[item.id] || state.installments?.[item.id])) {
    showStatus("Cette propriété n'est plus disponible pour un paiement comptant.");
    return;
  }
  recordTransaction(player.id, BANK_ID, item.price, `CITADELLE Pay · ${item.label}`);
  if (item.type === "property") {
    state.owners[item.id] = player.id;
    state.history[state.history.length - 1].metadata = { action: "property-purchase", propertyId: item.id };
  }
  saveGame();
  clearStatus();
  renderAll();
  showStatus(`Paiement fictif confirmé pour ${item.label}. Aucun argent réel n'a été transféré.`);
});

document.querySelector("#declaration-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!state) {
    showStatus("Créez une partie dans CITADELLE Banque avant de déposer un dossier.");
    return;
  }
  const market = document.querySelector("#declaration-market").value;
  const player = playerById(document.querySelector("#declaration-player").value);
  const details = document.querySelector("#declaration-details").value.trim();
  if (!market || !player || !details) {
    showStatus("Complétez les champs du dossier.");
    return;
  }
  const year = new Date().getFullYear();
  const sequence = String(declarationCases.length + 1).padStart(4, "0");
  declarationCases.unshift({
    reference: `DM-${year}-${sequence}`,
    market,
    playerName: player.name,
    details,
    status: "En cours d'examen",
    date: new Date().toLocaleDateString("fr-FR"),
  });
  saveCases();
  document.querySelector("#declaration-form").reset();
  clearStatus();
  renderAuthority();
});

document.querySelector("#hub-chat-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = document.querySelector("#hub-chat-text");
  const text = input.value.trim();
  if (!state?.gameId || !text || isSpectatorGame(state.gameId)) return;
  try {
    await eventsBus.request("game:chat", { gameId: state.gameId, text });
    input.value = "";
  } catch (error) {
    showStatus(error.message);
  }
});

makeSetupPlayer("Joueur 1", false);
makeSetupPlayer("Joueur 2", false);
const requestedView = window.location.hash.slice(1);
currentView = VALID_VIEWS.includes(requestedView) ? requestedView : "hub";
document.querySelectorAll(".view").forEach((element) => {
  element.hidden = element.dataset.view !== currentView;
});
document.querySelectorAll(".app-nav [data-view]").forEach((button) => {
  button.classList.toggle("active", button.dataset.view === currentView);
  if (button.dataset.view === currentView) button.setAttribute("aria-current", "page");
});
if (!window.location.hash) window.location.hash = currentView;
renderAll();

if (state?.gameId) {
  eventsBus
    .attachGame(state, (updatedState) => {
      state = updatedState;
      renderAll();
    })
    .then((response) => {
      hubChatMessages = response?.room?.chat || [];
      renderHubChat(hubChatMessages);
    })
    .catch((error) => showStatus(`Connexion à la partie impossible : ${error.message}`));
} else if (!state)
  eventsBus
    .restoreLastGame((updatedState) => {
      if (!updatedState) return;
      state = updatedState;
      renderAll();
    })
    .catch((error) => showStatus(`Reprise de la partie impossible : ${error.message}`));
eventsBus.on("game:chat", (response) => {
  if (response.gameId === state?.gameId && response.message) {
    hubChatMessages.push(response.message);
    hubChatMessages = hubChatMessages.slice(-50);
    appendHubChatMessage(response.message);
  }
});
eventsBus.on("state-conflict", () =>
  showStatus("Une modification concurrente a été reçue; l'état du serveur a été rechargé.")
);
