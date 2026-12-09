import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const multiplayer = await import("../scripts/multiplayer.js");
const { attachMultiplayer } = multiplayer.default ?? multiplayer;

const storagePath = path.join(os.tmpdir(), `citadelle-lifecycle-${process.pid}-${Date.now()}.json`);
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

function lastRoomId(sent) {
  return sent.filter((message) => message.type === "room:joined").at(-1).payload.room.gameId;
}

const SETTINGS = { mode: "async", aiPlayers: 0, startingBalance: 1500 };

let room;
let aliceMember;
let bobMember;

test.before(() => {
  const aliceSent = [];
  server.route(fakeSocket(aliceSent), {
    type: "lobby:create",
    payload: { name: "Alice", settings: SETTINGS },
  });
  room = server.rooms.get(lastRoomId(aliceSent));
  aliceMember = room.players[0];

  const bobSent = [];
  server.route(fakeSocket(bobSent), { type: "lobby:join", payload: { code: room.code, name: "Bob" } });
  bobMember = room.players[1];

  const hostSent = [];
  const hostSocket = fakeSocket(hostSent);
  server.clients.set(hostSocket, { gameId: room.id, playerId: aliceMember.id, role: "player" });
  server.startRoom(hostSocket, { gameId: room.id });
});

test("skipTimedTurn passe le tour du joueur inactif et journalise le dépassement", () => {
  const state = room.state;
  const inactive = state.players[state.activePlayer];
  const previousRevision = room.revision;

  server.skipTimedTurn(room);

  assert.equal(state.boardLog.at(-1).type, "turn-timeout");
  assert.equal(state.boardLog.at(-1).playerId, inactive.id);
  assert.equal(state.activePlayer, (state.players.indexOf(inactive) + 1) % state.players.length);
  assert.equal(room.revision, previousRevision + 1);
  assert.equal(state.syncRevision, room.revision);
});

test("disconnectMember active la grâce et suspend le minuteur du tour", () => {
  const state = room.state;
  state.activePlayer = state.players.findIndex((player) => player.id === bobMember.id);
  room.turnDeadlineAt = Date.now() + 5000;
  server.setTurnTimer(room, 5000);
  assert.ok(server.turnTimers.has(room.id));

  server.disconnectMember(room, bobMember);

  assert.equal(bobMember.connected, false);
  assert.ok(bobMember.disconnectedAt <= Date.now());
  assert.ok(bobMember.graceDeadlineAt > Date.now());
  assert.ok(room.turnRemainingMs > 0 && room.turnRemainingMs <= 5000);
  assert.equal(room.turnDeadlineAt, null);
  assert.equal(server.turnTimers.has(room.id), false);
});

test("expireDisconnectedPlayers laisse les joueurs encore dans le délai de grâce", () => {
  bobMember.graceDeadlineAt = Date.now() + 60000;
  server.expireDisconnectedPlayers();
  assert.equal(room.status, "running");
  assert.equal(bobMember.abandoned, false);
});

test("expireDisconnectedPlayers abandonne le joueur hors délai et remet son patrimoine à la banque", () => {
  const state = room.state;
  const bobId = bobMember.id;
  state.owners = { "rue-1": bobId, "gare-1": aliceMember.id };
  state.buildings = { "rue-1": 2 };
  state.mortgages = { "rue-1": true };
  state.installments = { "rue-1": [] };
  state.activePlayer = state.players.findIndex((player) => player.id === bobId);
  bobMember.graceDeadlineAt = Date.now() - 1;
  const historyLength = state.history.length;

  server.expireDisconnectedPlayers();

  assert.equal(bobMember.abandoned, true);
  const bobPlayer = state.players.find((player) => player.id === bobId);
  assert.equal(bobPlayer.balance, 0);
  assert.equal(bobPlayer.isAbandoned, true);
  assert.deepEqual(state.owners, { "gare-1": aliceMember.id });
  assert.deepEqual(state.buildings, {});
  assert.deepEqual(state.mortgages, {});
  assert.deepEqual(state.installments, {});
  const entry = state.history.at(-1);
  assert.equal(entry.metadata.action, "player-abandoned");
  assert.equal(entry.metadata.playerId, bobId);
  assert.equal(state.history.length, historyLength + 1);
  assert.notEqual(
    state.activePlayer,
    state.players.findIndex((player) => player.id === bobId)
  );
});

test("finishRoom clôture la partie quand il ne reste qu'un joueur", () => {
  const state = room.state;
  assert.equal(room.status, "finished");
  assert.equal(room.finishReason, "last-player");
  assert.equal(state.status, "finished");
  assert.ok(Array.isArray(room.results) && room.results.length === 2);

  const alice = room.results.find((result) => result.name === "Alice");
  const bob = room.results.find((result) => result.name === "Bob");
  assert.equal(alice.abandoned, false);
  assert.equal(bob.abandoned, true);
  assert.equal(room.results[0].name, "Alice");
  assert.ok(room.events.some((event) => event.type === "game:finished" && event.reason === "last-player"));
});

test("finishRoom est idempotent", () => {
  const finishedAt = room.finishedAt;
  server.finishRoom(room, "time-limit");
  assert.equal(room.status, "finished");
  assert.equal(room.finishReason, "last-player");
  assert.equal(room.finishedAt, finishedAt);
});
