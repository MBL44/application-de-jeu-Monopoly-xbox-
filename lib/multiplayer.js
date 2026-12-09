import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { PROPERTIES } from "../apps/shared/properties.js";
import { getDatabase } from "./mongodb.js";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_PLAYERS = 6;

export function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

export function cleanName(value) {
  const name = String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 24);
  if (!name) fail("Saisissez un pseudonyme.");
  return name;
}

export function cleanSettings(input = {}) {
  const mode = ["standard", "quick", "async"].includes(input.mode) ? input.mode : "standard";
  const integer = (value, fallback, min, max) => {
    const number = Number(value);
    return Number.isSafeInteger(number) ? Math.min(max, Math.max(min, number)) : fallback;
  };
  return {
    mode,
    visibility: input.visibility === "public" ? "public" : "private",
    maxPlayers: integer(input.maxPlayers, 6, 2, MAX_PLAYERS),
    startingBalance: integer(input.startingBalance, 1500, 0, 999999999),
    aiPlayers: integer(input.aiPlayers, 0, 0, MAX_PLAYERS - 1),
    turnDurationSeconds:
      mode === "async" ? 0 : integer(input.turnDurationSeconds, mode === "quick" ? 45 : 120, 30, 600),
    gameDurationMinutes: integer(input.gameDurationMinutes, 0, 0, 10080),
    allowSpectators: input.allowSpectators !== false,
    auctionsEnabled: mode === "quick" || input.auctionsEnabled !== false,
    freeParkingJackpot: Boolean(input.freeParkingJackpot),
    loansAllowed: Boolean(input.loansAllowed),
    rentMultiplier: mode === "quick" ? 2 : 1,
    targetWealth: mode === "quick" ? 5000 : 0,
  };
}

export function tokenDigest(token) {
  return createHash("sha256").update(String(token)).digest("hex");
}

function tokenMatches(token, digest) {
  if (typeof token !== "string" || typeof digest !== "string") return false;
  const candidate = Buffer.from(tokenDigest(token), "hex");
  const stored = Buffer.from(digest, "hex");
  return candidate.length === stored.length && timingSafeEqual(candidate, stored);
}

export function makeToken() {
  return randomBytes(32).toString("base64url");
}

export function makeCode() {
  return Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
}

export function publicRoom(room) {
  return {
    gameId: room._id,
    code: room.code,
    visibility: room.settings.visibility,
    status: room.status,
    lifecycle: room.lifecycle || "active",
    hostPlayerId: room.hostPlayerId,
    settings: room.settings,
    players: room.players.map(({ tokenHash, ...player }) => player),
    state: room.state || null,
    revision: room.revision,
    chat: (room.chat || []).slice(-50),
    results: room.results || null,
    finishReason: room.finishReason || null,
    createdAt: room.createdAt,
    startedAt: room.startedAt || null,
    finishedAt: room.finishedAt || null,
    archivedAt: room.archivedAt || null,
    pausedAt: room.pausedAt || null,
  };
}

export function playerWealth(state, player) {
  if (!state) return Number(player.balance) || 0;
  const portfolioValue = PROPERTIES.reduce((value, property) => {
    if (state.owners?.[property.id] !== player.id) return value;
    const building = state.buildings?.[property.id] || {};
    const propertyValue = state.mortgages?.[property.id] ? property.price / 2 : property.price;
    return (
      value +
      propertyValue +
      (building.houses || 0) * property.houseCost +
      (building.hotel ? 5 * property.houseCost : 0)
    );
  }, 0);
  return player.balance + portfolioValue;
}

export function makeResults(state, members = []) {
  const memberById = new Map(members.map((member) => [member.id, member]));
  const players = state?.players?.length
    ? state.players
    : members.map((member) => ({
        id: member.id,
        name: member.name,
        balance: 0,
        isAbandoned: Boolean(member.abandoned),
        isBot: false,
      }));
  return players
    .map((player) => ({
      playerId: player.id,
      name: player.name,
      balance: player.balance,
      netWorth: playerWealth(state, player),
      abandoned: Boolean(player.isAbandoned),
      isBot: Boolean(player.isBot),
      ownedProperties: Object.values(state.owners || {}).filter((ownerId) => ownerId === player.id).length,
      connected: Boolean(memberById.get(player.id)?.connected),
    }))
    .sort(
      (left, right) => Number(left.abandoned) - Number(right.abandoned) || right.netWorth - left.netWorth
    );
}

export async function roomsCollection() {
  return (await getDatabase()).collection("rooms");
}

function sessionsCollection() {
  return getDatabase().then((database) => database.collection("sessions"));
}

function sessionSecret() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) fail("SESSION_SECRET doit contenir au moins 32 caractères.", 500);
  return secret;
}

function signSessionId(sessionId) {
  return createHmac("sha256", sessionSecret()).update(sessionId).digest("base64url");
}

function sessionCookie(sessionId, maxAge = 60 * 60 * 24 * 30) {
  const parts = [
    `citadelle_session=${sessionId}.${signSessionId(sessionId)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (process.env.NODE_ENV === "production") parts.push("Secure");
  const domain = process.env.SESSION_COOKIE_DOMAIN;
  if (domain) {
    if (!/^\.[a-z0-9.-]+$/i.test(domain)) fail("SESSION_COOKIE_DOMAIN est invalide.", 500);
    parts.push(`Domain=${domain}`);
  }
  return parts.join("; ");
}

export async function createBrowserSession(request, gameId, member) {
  const existing = await browserSession(request);
  const rawCookie = request?.headers.get("cookie") || "";
  const match = rawCookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("citadelle_session="));
  const sessionId =
    existing && match
      ? match.slice("citadelle_session=".length).split(".")[0]
      : randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const memberships = existing?.memberships || [];
  const withoutGame = memberships.filter((membership) => membership.gameId !== gameId);
  const nextMemberships = [
    ...withoutGame,
    {
      gameId,
      playerId: member.id,
      tokenHash: member.tokenHash,
      joinedAt: Date.now(),
    },
  ];
  await (
    await sessionsCollection()
  ).updateOne(
    { _id: tokenDigest(sessionId) },
    {
      $set: {
        memberships: nextMemberships,
        gameId,
        playerId: member.id,
        tokenHash: member.tokenHash,
        activeGameId: gameId,
        lastUsedAt: new Date(),
        expiresAt,
      },
      $setOnInsert: { createdAt: new Date() },
    },
    { upsert: true }
  );
  return sessionCookie(sessionId);
}

export async function removeBrowserSessionMembership(request, gameId) {
  const session = await browserSession(request);
  if (!session) return;
  const memberships = (session.memberships || []).filter((membership) => membership.gameId !== gameId);
  const latest = memberships.at(-1) || null;
  await (
    await sessionsCollection()
  ).updateOne(
    { _id: session._id },
    {
      $set: {
        memberships,
        activeGameId: latest?.gameId || null,
        gameId: latest?.gameId || null,
        playerId: latest?.playerId || null,
        tokenHash: latest?.tokenHash || null,
        lastUsedAt: new Date(),
      },
    }
  );
}

export function clearedSessionCookie() {
  return sessionCookie("deleted", 0);
}

export async function browserSession(request) {
  const rawCookie = request.headers.get("cookie") || "";
  const match = rawCookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("citadelle_session="));
  if (!match) return null;
  const [sessionId, signature, extra] = match.slice("citadelle_session=".length).split(".");
  if (!sessionId || !signature || extra) return null;
  const expected = Buffer.from(signSessionId(sessionId));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  const session = await (
    await sessionsCollection()
  ).findOne({
    _id: tokenDigest(sessionId),
    expiresAt: { $gt: new Date() },
  });
  if (!session) return null;
  return session;
}

export async function restoreBrowserSession(request, gameId = null) {
  const session = await browserSession(request);
  if (!session) return null;
  const memberships = session.memberships?.length
    ? session.memberships
    : [
        {
          gameId: session.gameId,
          playerId: session.playerId,
          tokenHash: session.tokenHash,
        },
      ];
  const membership = gameId
    ? memberships.find((item) => item.gameId === gameId)
    : memberships.find((item) => item.gameId === (session.activeGameId || session.gameId)) ||
      memberships.at(-1);
  if (!membership) return null;
  const room = await (await roomsCollection()).findOne({ _id: membership.gameId });
  const member = room?.players.find(
    (player) =>
      player.id === membership.playerId && !player.abandoned && player.tokenHash === membership.tokenHash
  );
  if (!room || !member) return null;
  await (await sessionsCollection()).updateOne({ _id: session._id }, { $set: { lastUsedAt: new Date() } });
  return { room, member };
}

export async function findRoom(identifier) {
  const rooms = await roomsCollection();
  const room = await rooms.findOne({
    $or: [{ _id: identifier }, { code: String(identifier).toUpperCase() }],
  });
  if (!room) fail("Cette partie est introuvable.", 404);
  return room;
}

export async function memberFromRequest(room, request) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  let member = token ? room.players.find((player) => tokenMatches(token, player.tokenHash)) : null;
  if (!member) {
    const session = await browserSession(request);
    const memberships = session?.memberships?.length
      ? session.memberships
      : [
          {
            gameId: session?.gameId,
            playerId: session?.playerId,
            tokenHash: session?.tokenHash,
          },
        ];
    const membership = memberships.find((item) => item.gameId === room._id);
    if (membership) {
      member = room.players.find(
        (player) => player.id === membership.playerId && player.tokenHash === membership.tokenHash
      );
      if (member) {
        await (
          await sessionsCollection()
        ).updateOne({ _id: session._id }, { $set: { lastUsedAt: new Date() } });
      }
    }
  }
  if (!member || member.abandoned) fail("Le jeton de reprise est invalide.", 401);
  return member;
}

export function makeGameState(room) {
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
      id: `bot-${randomUUID()}`,
      name: `Banque IA ${index + 1}`,
      balance: room.settings.startingBalance,
      savingsBalance: 0,
      projectBalance: 0,
      isBot: true,
      isAbandoned: false,
    });
  }
  return {
    gameId: room._id,
    settings: room.settings,
    status: "running",
    players,
    history: [],
    positions: Object.fromEntries(players.map((player) => [player.id, 0])),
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

export function validGameState(room, state) {
  if (!state || typeof state !== "object" || state.gameId !== room._id) return false;
  if (
    !Array.isArray(state.players) ||
    state.players.length !== room.state?.players.length ||
    !Array.isArray(state.history) ||
    !Array.isArray(state.boardLog)
  )
    return false;
  if (
    !Number.isSafeInteger(state.activePlayer) ||
    state.activePlayer < 0 ||
    state.activePlayer >= state.players.length
  )
    return false;
  const expected = room.state.players;
  if (
    state.players.some((player, index) => {
      const original = expected[index];
      return (
        !player ||
        player.id !== original.id ||
        player.name !== original.name ||
        Boolean(player.isBot) !== Boolean(original.isBot) ||
        Boolean(player.isAbandoned) !== Boolean(original.isAbandoned) ||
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
    return Buffer.byteLength(JSON.stringify(state)) <= 256 * 1024;
  } catch {
    return false;
  }
}

export function apiError(error) {
  const status = Number.isInteger(error?.status) ? error.status : error instanceof SyntaxError ? 400 : 500;
  const safeLabel = (value) =>
    typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value) ? value : undefined;
  const details = {
    name: safeLabel(error?.name) || "Error",
    status,
    ...(Number.isInteger(error?.code) || safeLabel(error?.code) ? { code: error.code } : {}),
    ...(safeLabel(error?.codeName) ? { codeName: error.codeName } : {}),
    ...(safeLabel(error?.cause?.name) ? { causeName: error.cause.name } : {}),
  };
  console.error("CITADELLE API request failed:", details);
  const message = status === 500 ? "Une erreur serveur est survenue." : error.message;
  return Response.json({ error: message }, { status });
}
