import {
  eventsBus,
  GAME_STORAGE_KEY,
  getActiveGameId,
  getMultiplayerSession,
  getScopedStorageKey,
  isSpectatorGame,
  readGameState,
  setActiveGame,
  writeGameState,
} from "./events-bus.js";

export const STORAGE_KEY = GAME_STORAGE_KEY;
export const TRAVEL_BOOKINGS_KEY = "citadelle-travel-bookings-v1";
export const BANK_ID = "bank";
export const MAX_AMOUNT = 999999999;

export function loadGame() {
  const game = readGameState();
  if (!game) return null;
  if (
    !game ||
    !Array.isArray(game.players) ||
    !Array.isArray(game.history) ||
    game.players.length < 2 ||
    game.players.length > 6 ||
    game.players.some(
      (player) =>
        !player ||
        typeof player.id !== "string" ||
        typeof player.name !== "string" ||
        !Number.isSafeInteger(player.balance)
    )
  ) {
    throw new Error("La partie sauvegardée est invalide.");
  }
  game.positions = game.positions || Object.fromEntries(game.players.map((player) => [player.id, 0]));
  game.activePlayer = Number.isInteger(game.activePlayer) ? game.activePlayer % game.players.length : 0;
  game.doubles = game.doubles || {};
  game.owners = game.owners || {};
  game.buildings = game.buildings || {};
  game.mortgages = game.mortgages || {};
  game.installments = game.installments || {};
  game.tradeOffers = Array.isArray(game.tradeOffers) ? game.tradeOffers : [];
  game.boardLog = Array.isArray(game.boardLog) ? game.boardLog : [];
  game.turnNumber = Number.isSafeInteger(game.turnNumber) ? game.turnNumber : game.boardLog.length;
  return game;
}

export function saveGame(game) {
  if (game && isSpectatorGame(game.gameId || getActiveGameId())) return;
  writeGameState(game, { publish: Boolean(game?.gameId) });
}

export function connectGameEvents(game, onState) {
  return eventsBus.attachGame(game, onState);
}

export function restoreLastGame(onState) {
  return eventsBus.restoreLastGame(onState);
}

export function scopedStorageKey(baseKey) {
  return getScopedStorageKey(baseKey);
}

export function activateGame(gameId) {
  setActiveGame(gameId);
}

export function currentPlayerId(gameId = getActiveGameId()) {
  return getMultiplayerSession(gameId)?.playerId || null;
}

export function transact(game, from, to, amount, description, metadata = {}, mutation = null) {
  if (!game || from === to || !Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_AMOUNT) {
    throw new Error("Cette opération n'est pas valide.");
  }

  const payer = from === BANK_ID ? null : game.players.find((player) => player.id === from);
  const receiver = to === BANK_ID ? null : game.players.find((player) => player.id === to);
  if ((from !== BANK_ID && !payer) || (to !== BANK_ID && !receiver)) {
    throw new Error("Un des comptes sélectionnés est introuvable.");
  }
  if (payer && payer.balance < amount) {
    throw new Error(`${payer.name} n'a pas assez de fonds de jeu.`);
  }

  const updatedGame = JSON.parse(JSON.stringify(game));
  const updatedPayer = from === BANK_ID ? null : updatedGame.players.find((player) => player.id === from);
  const updatedReceiver = to === BANK_ID ? null : updatedGame.players.find((player) => player.id === to);
  const changes = {};
  if (updatedPayer) {
    updatedPayer.balance -= amount;
    changes[from] = -amount;
  }
  if (updatedReceiver) {
    updatedReceiver.balance += amount;
    if (!Number.isSafeInteger(updatedReceiver.balance)) {
      throw new Error(`${updatedReceiver.name} dépasserait la limite de solde autorisée.`);
    }
    changes[to] = amount;
  }
  updatedGame.history.push({
    from,
    to,
    amount,
    description,
    time: new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }),
    timestamp: Date.now(),
    changes,
    metadata,
  });
  if (mutation) mutation(updatedGame);
  updatedGame.updatedAt = Date.now();
  saveGame(updatedGame);
  Object.assign(game, updatedGame);
}

export function money(value) {
  return `${new Intl.NumberFormat("fr-FR").format(value)} M`;
}

export function playerName(game, id) {
  if (id === BANK_ID) return "Banque";
  return game.players.find((player) => player.id === id)?.name || "Joueur";
}
