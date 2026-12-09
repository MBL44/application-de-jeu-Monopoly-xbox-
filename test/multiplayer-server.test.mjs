import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const multiplayer = await import("../scripts/multiplayer.js");
const { attachMultiplayer } = multiplayer.default ?? multiplayer;

const storagePath = path.join(os.tmpdir(), `citadelle-test-${process.pid}-${Date.now()}.json`);
const server = attachMultiplayer(new http.Server(), { storagePath });

test.after(() => {
  for (const gameId of [...server.turnTimers.keys()]) server.clearTurnTimer(gameId);
  for (const gameId of [...server.gameTimers.keys()]) server.clearGameTimer(gameId);
  clearInterval(server.graceTimer);
  for (const socket of [...server.wss.clients]) server.wss.clients.delete(socket);
  server.wss.close();
  fs.rmSync(storagePath, { force: true });
});

function fakeSocket(sent) {
  const socket = { readyState: 1, send: (data) => sent.push(JSON.parse(data)) };
  server.wss.clients.add(socket);
  return socket;
}

function lastMessage(sent, type) {
  return sent.filter((message) => message.type === type).at(-1);
}

const SETTINGS = { mode: "async", aiPlayers: 1, startingBalance: 1500 };

test("createRoom crée un salon en attente avec un code d'invitation", () => {
  const sent = [];
  const socket = fakeSocket(sent);
  server.route(socket, {
    type: "lobby:create",
    payload: { name: "Alice", settings: SETTINGS },
    requestId: "r1",
  });
  const joined = lastMessage(sent, "room:joined");
  assert.ok(joined, "room:joined attendu");
  const room = server.rooms.get(joined.payload.room.gameId);
  assert.equal(room.status, "waiting");
  assert.equal(room.players.length, 1);
  assert.equal(room.players[0].name, "Alice");
  assert.equal(room.hostPlayerId, room.players[0].id);
  assert.match(room.code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  assert.equal(room.settings.mode, "async");
});

test("joinRoom refuse un pseudonyme déjà pris et un salon plein", () => {
  const room = [...server.rooms.values()].at(-1);
  const sent = [];
  server.route(fakeSocket(sent), { type: "lobby:join", payload: { code: room.code, name: "Bob" } });
  assert.equal(room.players.length, 2);

  const duplicate = [];
  assert.throws(
    () =>
      server.route(fakeSocket(duplicate), { type: "lobby:join", payload: { code: room.code, name: "bob" } }),
    /pseudonyme est déjà utilisé/
  );

  room.settings.maxPlayers = 2;
  assert.throws(
    () =>
      server.route(fakeSocket(duplicate), {
        type: "lobby:join",
        payload: { code: room.code, name: "Carol" },
      }),
    /plus de place/
  );
  room.settings.maxPlayers = 6;
});

test("startRoom lance la partie et initialise l'état du plateau", () => {
  const room = [...server.rooms.values()].at(-1);
  const host = room.players[0];
  const sent = [];
  const socket = fakeSocket(sent);
  server.clients.set(socket, { gameId: room.id, playerId: host.id, role: "player" });

  server.startRoom(socket, { gameId: room.id }, "s1");
  assert.equal(room.status, "running");
  assert.equal(room.revision, 1);
  const players = room.state.players;
  assert.equal(players.length, 3);
  assert.equal(players.filter((player) => player.isBot).length, 1);
  assert.ok(players.every((player) => player.balance === 1500));
  assert.deepEqual(Object.values(room.state.positions), [0, 0, 0]);
  assert.equal(room.state.activePlayer, 0);
  assert.ok(lastMessage(sent, "game:state"));

  assert.throws(() => server.startRoom(socket, { gameId: room.id }), /déjà lancée/);
});

test("updateGame accepte un état valide et incrémente la révision", () => {
  const room = [...server.rooms.values()].at(-1);
  const human = room.state.players.find((player) => !player.isBot);
  const sent = [];
  const socket = fakeSocket(sent);
  server.clients.set(socket, { gameId: room.id, playerId: human.id, role: "player" });

  const state = structuredClone(room.state);
  state.positions[human.id] = 7;
  state.history.push({
    from: "bank",
    to: human.id,
    amount: 200,
    description: "Passage par la case Départ",
    changes: { [human.id]: 200 },
  });
  state.players.find((player) => player.id === human.id).balance += 200;
  server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state }, "u1");

  const accepted = lastMessage(sent, "game:update:accepted");
  assert.ok(accepted, "game:update:accepted attendu");
  assert.equal(room.revision, 2);
  assert.equal(room.state.positions[human.id], 7);
  assert.equal(room.state.syncRevision, 2);
  assert.equal(room.state.status, "running");
});

test("updateGame rejette les positions hors plateau et les soldes négatifs", () => {
  const room = [...server.rooms.values()].at(-1);
  const human = room.state.players.find((player) => !player.isBot);
  const sent = [];
  const socket = fakeSocket(sent);
  server.clients.set(socket, { gameId: room.id, playerId: human.id, role: "player" });

  const beyondBoard = structuredClone(room.state);
  beyondBoard.positions[human.id] = 40;
  assert.throws(
    () => server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state: beyondBoard }),
    /état de partie envoyé est invalide/
  );

  const negativeBalance = structuredClone(room.state);
  negativeBalance.players.find((player) => player.id === human.id).balance = -1;
  assert.throws(
    () => server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state: negativeBalance }),
    /état de partie envoyé est invalide/
  );

  const wrongPlayerCount = structuredClone(room.state);
  wrongPlayerCount.players = wrongPlayerCount.players.slice(0, 2);
  assert.throws(
    () =>
      server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state: wrongPlayerCount }),
    /état de partie envoyé est invalide/
  );

  assert.equal(room.revision, 2);
});

test("updateGame rejette un solde fabriqué sans transaction correspondante", () => {
  const room = [...server.rooms.values()].at(-1);
  const human = room.state.players.find((player) => !player.isBot);
  const sent = [];
  const socket = fakeSocket(sent);
  server.clients.set(socket, { gameId: room.id, playerId: human.id, role: "player" });

  const forged = structuredClone(room.state);
  forged.players.find((player) => player.id === human.id).balance += 1000;
  assert.throws(
    () => server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state: forged }),
    /état de partie envoyé est invalide/
  );

  const untracked = structuredClone(room.state);
  untracked.players.find((player) => player.id === human.id).balance += 200;
  untracked.history.push({ from: "bank", to: human.id, amount: 200, description: "Triche" });
  assert.throws(
    () => server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state: untracked }),
    /état de partie envoyé est invalide/
  );
});

test("updateGame rejette un historique malformé", () => {
  const room = [...server.rooms.values()].at(-1);
  const human = room.state.players.find((player) => !player.isBot);
  const sent = [];
  const socket = fakeSocket(sent);
  server.clients.set(socket, { gameId: room.id, playerId: human.id, role: "player" });

  const negativeAmount = structuredClone(room.state);
  negativeAmount.history.push({ from: "p1", to: "bank", amount: -10, changes: { p1: -10 } });
  assert.throws(
    () => server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state: negativeAmount }),
    /état de partie envoyé est invalide/
  );

  const unknownPlayer = structuredClone(room.state);
  unknownPlayer.history.push({ from: "bank", to: "ghost", amount: 100, changes: { ghost: 100 } });
  assert.throws(
    () => server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state: unknownPlayer }),
    /état de partie envoyé est invalide/
  );

  assert.equal(room.revision, 2);
});

test("updateGame accepte un joueur abandonné avec un solde remis à zéro", () => {
  const room = [...server.rooms.values()].at(-1);
  const human = room.state.players.find((player) => !player.isBot);
  const sent = [];
  const socket = fakeSocket(sent);
  server.clients.set(socket, { gameId: room.id, playerId: human.id, role: "player" });

  const bot = room.state.players.find((player) => player.isBot);
  bot.isAbandoned = true;
  bot.balance = 0;
  const state = structuredClone(room.state);
  state.history.push({
    from: bot.id,
    to: "bank",
    amount: 0,
    description: "Abandon",
    changes: {},
    metadata: { action: "player-abandoned", playerId: bot.id },
  });
  server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state }, "a1");
  assert.ok(lastMessage(sent, "game:update:accepted"));
});

test("updateGame signale un conflit en cas de révision périmée", () => {
  const room = [...server.rooms.values()].at(-1);
  const human = room.state.players.find((player) => !player.isBot);
  const sent = [];
  const socket = fakeSocket(sent);
  server.clients.set(socket, { gameId: room.id, playerId: human.id, role: "player" });

  server.updateGame(socket, { gameId: room.id, baseRevision: 1, state: structuredClone(room.state) }, "c1");
  const conflict = lastMessage(sent, "game:conflict");
  assert.ok(conflict, "game:conflict attendu");
  assert.equal(conflict.payload.revision, room.revision);
});

test("updateGame refuse les spectateurs", () => {
  const room = [...server.rooms.values()].at(-1);
  const sent = [];
  const socket = fakeSocket(sent);
  server.clients.set(socket, { gameId: room.id, playerId: "x", role: "spectator" });
  assert.throws(
    () => server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state: room.state }),
    /Seuls les joueurs/
  );
});

test("runBotTurn lance deux dés valides, déplace le pion et paie le passage par la case Départ", () => {
  const room = [...server.rooms.values()].at(-1);
  const state = room.state;
  const botIndex = state.players.findIndex((player) => player.isBot);
  const bot = state.players[botIndex];

  for (let iteration = 0; iteration < 100; iteration += 1) {
    if (state.activePlayer !== botIndex) break;
    const previousPosition = state.positions[bot.id];
    const previousBalance = bot.balance;
    const historyLength = state.history.length;

    server.runBotTurn(room, bot);

    const entry = state.boardLog.at(-1);
    assert.equal(entry.type, "bot-turn");
    assert.equal(entry.playerId, bot.id);
    const [dieOne, dieTwo] = entry.dice;
    assert.ok(dieOne >= 1 && dieOne <= 6, `dé 1 invalide : ${dieOne}`);
    assert.ok(dieTwo >= 1 && dieTwo <= 6, `dé 2 invalide : ${dieTwo}`);

    const expectedPosition = (previousPosition + dieOne + dieTwo) % 40;
    assert.equal(state.positions[bot.id], expectedPosition);

    if (expectedPosition < previousPosition) {
      assert.equal(bot.balance, previousBalance + 200);
      const bonus = state.history[historyLength];
      assert.equal(bonus.amount, 200);
      assert.equal(bonus.metadata.action, "bot-pass-go");
    } else {
      assert.equal(bot.balance, previousBalance);
      assert.equal(state.history.length, historyLength);
    }

    if (dieOne !== dieTwo) {
      assert.notEqual(state.activePlayer, botIndex, "le tour doit passer après un lancer sans double");
      break;
    }
  }

  assert.notEqual(state.activePlayer, botIndex);
});

test("updateGame rejette un patrimoine incohérent", () => {
  const room = [...server.rooms.values()].at(-1);
  const human = room.state.players.find((player) => !player.isBot && !player.isAbandoned);
  const sent = [];
  const socket = fakeSocket(sent);
  server.clients.set(socket, { gameId: room.id, playerId: human.id, role: "player" });

  const ghostOwner = structuredClone(room.state);
  ghostOwner.owners["rue-de-la-paix"] = "ghost";
  assert.throws(
    () => server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state: ghostOwner }),
    /état de partie envoyé est invalide/
  );

  const ownerlessBuilding = structuredClone(room.state);
  ownerlessBuilding.buildings["rue-de-la-paix"] = { houses: 1, hotel: false };
  assert.throws(
    () =>
      server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state: ownerlessBuilding }),
    /état de partie envoyé est invalide/
  );

  const tooManyHouses = structuredClone(room.state);
  tooManyHouses.owners["rue-de-la-paix"] = human.id;
  tooManyHouses.buildings["rue-de-la-paix"] = { houses: 5, hotel: false };
  assert.throws(
    () => server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state: tooManyHouses }),
    /état de partie envoyé est invalide/
  );

  const hotelWithHouses = structuredClone(room.state);
  hotelWithHouses.owners["rue-de-la-paix"] = human.id;
  hotelWithHouses.buildings["rue-de-la-paix"] = { houses: 2, hotel: true };
  assert.throws(
    () => server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state: hotelWithHouses }),
    /état de partie envoyé est invalide/
  );

  const unownedMortgage = structuredClone(room.state);
  unownedMortgage.mortgages["rue-de-la-paix"] = true;
  assert.throws(
    () => server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state: unownedMortgage }),
    /état de partie envoyé est invalide/
  );

  const orphanInstallment = structuredClone(room.state);
  orphanInstallment.owners["rue-de-la-paix"] = human.id;
  orphanInstallment.installments["autre-rue"] = { remaining: 3 };
  assert.throws(
    () =>
      server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state: orphanInstallment }),
    /état de partie envoyé est invalide/
  );

  const staleDoubles = structuredClone(room.state);
  staleDoubles.doubles[human.id] = 3;
  assert.throws(
    () => server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state: staleDoubles }),
    /état de partie envoyé est invalide/
  );

  const ghostDoubles = structuredClone(room.state);
  ghostDoubles.doubles["ghost"] = 1;
  assert.throws(
    () => server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state: ghostDoubles }),
    /état de partie envoyé est invalide/
  );

  assert.equal(room.revision, 3);
});

test("updateGame accepte un patrimoine et un historique solvables", () => {
  const room = [...server.rooms.values()].at(-1);
  const human = room.state.players.find((player) => !player.isBot && !player.isAbandoned);
  const sent = [];
  const socket = fakeSocket(sent);
  server.clients.set(socket, { gameId: room.id, playerId: human.id, role: "player" });

  const state = structuredClone(room.state);
  const price = 600;
  state.owners["rue-de-la-paix"] = human.id;
  state.buildings["rue-de-la-paix"] = { houses: 1, hotel: false };
  state.mortgages["rue-de-la-paix"] = true;
  state.installments["rue-de-la-paix"] = { remaining: 3 };
  state.doubles[human.id] = 1;
  state.history.push({
    from: human.id,
    to: "bank",
    amount: price,
    description: "Achat",
    changes: { [human.id]: -price },
  });
  state.players.find((player) => player.id === human.id).balance -= price;

  server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state }, "p1");
  assert.ok(lastMessage(sent, "game:update:accepted"));
  assert.equal(room.revision, 4);
});

test("updateGame rejette un historique qui rend un joueur insolvable", () => {
  const room = [...server.rooms.values()].at(-1);
  const human = room.state.players.find((player) => !player.isBot && !player.isAbandoned);
  const sent = [];
  const socket = fakeSocket(sent);
  server.clients.set(socket, { gameId: room.id, playerId: human.id, role: "player" });

  const overspend = structuredClone(room.state);
  overspend.history.push({
    from: human.id,
    to: "bank",
    amount: 5000,
    description: "Dépense impossible",
    changes: { [human.id]: -5000 },
  });
  overspend.history.push({
    from: "bank",
    to: human.id,
    amount: 5000,
    description: "Remboursement",
    changes: { [human.id]: 5000 },
  });
  assert.throws(
    () => server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state: overspend }),
    /état de partie envoyé est invalide/
  );

  const ghostSender = structuredClone(room.state);
  ghostSender.history.push({ from: "ghost", to: "bank", amount: 10, changes: {} });
  assert.throws(
    () => server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state: ghostSender }),
    /état de partie envoyé est invalide/
  );

  const hugeAmount = structuredClone(room.state);
  hugeAmount.history.push({ from: "bank", to: human.id, amount: 1000000000, changes: {} });
  assert.throws(
    () => server.updateGame(socket, { gameId: room.id, baseRevision: room.revision, state: hugeAmount }),
    /état de partie envoyé est invalide/
  );

  assert.equal(room.revision, 4);
});
