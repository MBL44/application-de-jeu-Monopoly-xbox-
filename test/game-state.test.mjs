import test from "node:test";
import assert from "node:assert/strict";

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
  clear: () => storage.clear(),
};
globalThis.location = {
  port: "4173",
  search: "",
  origin: "http://localhost",
  host: "localhost",
  protocol: "http:",
};
globalThis.window = { dispatchEvent: () => {} };
globalThis.CustomEvent = class {
  constructor(type, options) {
    this.type = type;
    this.detail = options?.detail;
  }
};
globalThis.WebSocket = class {};

const { transact, loadGame, money, playerName, BANK_ID } = await import(
  "../apps/shared/game-state.js"
);

const ACTIVE_GAME_ID_KEY = "citadelle-active-game-v1";
const GAME_STORAGE_KEY = "citadelle-bank-game-v1";

function makeGame() {
  return {
    players: [
      { id: "p1", name: "Alice", balance: 1500 },
      { id: "p2", name: "Bob", balance: 800 },
    ],
    history: [],
  };
}

test("transact verse des fonds depuis la banque vers un joueur", () => {
  const game = makeGame();
  transact(game, BANK_ID, "p1", 200, "Passage par la case Départ");
  assert.equal(game.players[0].balance, 1700);
  assert.equal(game.players[1].balance, 800);
  const entry = game.history.at(-1);
  assert.equal(entry.from, "bank");
  assert.equal(entry.to, "p1");
  assert.equal(entry.amount, 200);
  assert.deepEqual(entry.changes, { p1: 200 });
});

test("transact transfère des fonds entre joueurs", () => {
  const game = makeGame();
  transact(game, "p1", "p2", 500, "Loyer");
  assert.equal(game.players[0].balance, 1000);
  assert.equal(game.players[1].balance, 1300);
  assert.deepEqual(game.history.at(-1).changes, { p1: -500, p2: 500 });
});

test("transact encaisse un paiement vers la banque", () => {
  const game = makeGame();
  transact(game, "p2", BANK_ID, 300, "Achat de propriété");
  assert.equal(game.players[1].balance, 500);
  assert.equal(game.history.length, 1);
});

test("transact refuse un paiement supérieur au solde", () => {
  const game = makeGame();
  assert.throws(
    () => transact(game, "p2", "p1", 900, "Loyer"),
    /n'a pas assez de fonds/,
  );
  assert.equal(game.players[1].balance, 800);
  assert.equal(game.players[0].balance, 1500);
  assert.equal(game.history.length, 0);
});

test("transact refuse un compte inconnu", () => {
  const game = makeGame();
  assert.throws(
    () => transact(game, "p1", "inconnu", 10, "Virement"),
    /introuvable/,
  );
});

test("transact applique la mutation fournie", () => {
  const game = makeGame();
  transact(game, "p1", BANK_ID, 100, "Achat", {}, (updated) => {
    updated.owners = { "rue-1": "p1" };
  });
  assert.deepEqual(game.owners, { "rue-1": "p1" });
});

test("money formate les montants en millions", () => {
  const normalize = (value) => value.replace(/[\u00a0\u202f]/g, " ");
  assert.equal(normalize(money(1500)), "1 500 M");
  assert.equal(normalize(money(0)), "0 M");
});

test("playerName résout la banque et les joueurs", () => {
  const game = makeGame();
  assert.equal(playerName(game, BANK_ID), "Banque");
  assert.equal(playerName(game, "p2"), "Bob");
  assert.equal(playerName(game, "absent"), "Joueur");
});

test("loadGame rejette une partie avec moins de deux joueurs", () => {
  storage.clear();
  storage.set(ACTIVE_GAME_ID_KEY, "g1");
  storage.set(
    `${GAME_STORAGE_KEY}:g1`,
    JSON.stringify({ gameId: "g1", players: [{ id: "p1", name: "Alice", balance: 1500 }], history: [] }),
  );
  assert.throws(() => loadGame(), /partie sauvegardée est invalide/);
});

test("loadGame rejette une partie corrompue", () => {
  storage.clear();
  storage.set(ACTIVE_GAME_ID_KEY, "g2");
  storage.set(
    `${GAME_STORAGE_KEY}:g2`,
    JSON.stringify({ gameId: "g2", players: "erreur", history: [] }),
  );
  assert.throws(() => loadGame(), /partie sauvegardée est invalide/);
});

test("loadGame complète les champs manquants d'une partie valide", () => {
  storage.clear();
  storage.set(ACTIVE_GAME_ID_KEY, "g3");
  storage.set(
    `${GAME_STORAGE_KEY}:g3`,
    JSON.stringify({
      gameId: "g3",
      players: [
        { id: "p1", name: "Alice", balance: 1500 },
        { id: "p2", name: "Bob", balance: 1500 },
      ],
      history: [],
      activePlayer: 7,
    }),
  );
  const game = loadGame();
  assert.deepEqual(game.positions, { p1: 0, p2: 0 });
  assert.equal(game.activePlayer, 1);
  assert.deepEqual(game.owners, {});
  assert.deepEqual(game.buildings, {});
  assert.deepEqual(game.mortgages, {});
  assert.deepEqual(game.tradeOffers, []);
  assert.equal(game.turnNumber, 0);
});
