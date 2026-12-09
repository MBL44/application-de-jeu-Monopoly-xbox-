"use strict";

const test = require("node:test");
const assert = require("node:assert");
const { cleanSettings, makeGameState } = require("../scripts/multiplayer");

test("cleanSettings applique les valeurs par défaut", () => {
  const settings = cleanSettings();
  assert.equal(settings.mode, "standard");
  assert.equal(settings.visibility, "private");
  assert.equal(settings.maxPlayers, 6);
  assert.equal(settings.startingBalance, 1500);
  assert.equal(settings.turnDurationSeconds, 120);
  assert.equal(settings.rentMultiplier, 1);
  assert.equal(settings.targetWealth, 0);
  assert.equal(settings.auctionsEnabled, true);
  assert.equal(settings.allowSpectators, true);
  assert.equal(settings.loansAllowed, false);
  assert.equal(settings.freeParkingJackpot, false);
  assert.equal(settings.aiPlayers, 0);
});

test("cleanSettings borne les valeurs hors limites", () => {
  const settings = cleanSettings({
    maxPlayers: 99,
    startingBalance: -5,
    turnDurationSeconds: 5,
    aiPlayers: 9,
  });
  assert.equal(settings.maxPlayers, 6);
  assert.equal(settings.startingBalance, 0);
  assert.equal(settings.turnDurationSeconds, 30);
  assert.equal(settings.aiPlayers, 5);
});

test("cleanSettings applique les réglages du mode rapide", () => {
  const settings = cleanSettings({ mode: "quick", turnDurationSeconds: 10 });
  assert.equal(settings.mode, "quick");
  assert.equal(settings.turnDurationSeconds, 30);
  assert.equal(settings.rentMultiplier, 2);
  assert.equal(settings.targetWealth, 5000);
  assert.equal(settings.auctionsEnabled, true);
});

test("cleanSettings neutralise le minuteur en mode asynchrone", () => {
  const settings = cleanSettings({ mode: "async", turnDurationSeconds: 120 });
  assert.equal(settings.mode, "async");
  assert.equal(settings.turnDurationSeconds, 0);
});

test("cleanSettings rejette un mode inconnu", () => {
  const settings = cleanSettings({ mode: "blitz" });
  assert.equal(settings.mode, "standard");
});

function makeRoom(overrides = {}) {
  return {
    id: "game-1",
    settings: cleanSettings({ startingBalance: 1500, aiPlayers: 1, ...overrides }),
    players: [
      { id: "p1", name: "Alice", role: "player" },
      { id: "p2", name: "Bob", role: "player" },
      { id: "s1", name: "Spectateur", role: "spectator" },
    ],
  };
}

test("makeGameState initialise les joueurs humains avec le solde de départ", () => {
  const state = makeGameState(makeRoom());
  assert.equal(state.gameId, "game-1");
  assert.equal(state.status, "running");
  assert.equal(state.players.length, 3);
  assert.deepEqual(state.players.map((player) => player.name).sort(), ["Alice", "Banque IA 1", "Bob"]);
  assert.ok(state.players.every((player) => player.balance === 1500));
  assert.ok(state.players.every((player) => player.savingsBalance === 0));
  assert.ok(state.players.filter((player) => !player.isBot).every((player) => !player.isAbandoned));
});

test("makeGameState marque les joueurs IA et positionne les pions au départ", () => {
  const state = makeGameState(makeRoom());
  const bots = state.players.filter((player) => player.isBot);
  assert.equal(bots.length, 1);
  assert.match(bots[0].id, /^bot-/);
  assert.deepEqual(Object.values(state.positions), [0, 0, 0]);
  assert.equal(state.activePlayer, 0);
  assert.equal(state.turnNumber, 0);
  assert.equal(state.syncRevision, 1);
  assert.deepEqual(state.history, []);
  assert.deepEqual(state.owners, {});
});
