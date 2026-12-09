import { randomUUID } from "node:crypto";
import {
  apiError,
  cleanName,
  cleanSettings,
  createBrowserSession,
  makeCode,
  makeToken,
  publicRoom,
  roomsCollection,
  tokenDigest,
} from "../../../lib/multiplayer.js";

export const runtime = "nodejs";

export async function GET() {
  try {
    const rooms = await roomsCollection();
    const available = await rooms
      .find(
        { "settings.visibility": "public", status: "waiting", lifecycle: { $ne: "archived" } },
        { projection: { _id: 1, code: 1, settings: 1, players: 1, createdAt: 1 } }
      )
      .sort({ createdAt: 1 })
      .limit(50)
      .toArray();
    return Response.json({
      rooms: available.map((room) => ({
        gameId: room._id,
        hostName: room.players.find((player) => player.id === room.hostPlayerId)?.name || "Hôte",
        mode: room.settings.mode,
        playerCount: room.players.filter((player) => player.role === "player" && !player.abandoned).length,
        maxPlayers: room.settings.maxPlayers,
        aiPlayers: room.settings.aiPlayers,
        createdAt: room.createdAt,
      })),
    });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const name = cleanName(body.name);
    const settings = cleanSettings(body.settings);
    if (settings.aiPlayers + 1 > settings.maxPlayers)
      throw Object.assign(new Error("Le nombre de pions IA dépasse les places disponibles."), {
        status: 400,
      });
    const token = makeToken();
    const member = {
      id: randomUUID(),
      name,
      role: "player",
      tokenHash: tokenDigest(token),
      connected: true,
      abandoned: false,
      joinedAt: Date.now(),
    };
    const rooms = await roomsCollection();
    let code = makeCode();
    while (await rooms.findOne({ code }, { projection: { _id: 1 } })) code = makeCode();
    const room = {
      _id: randomUUID(),
      code,
      status: "waiting",
      lifecycle: "active",
      hostPlayerId: member.id,
      settings,
      players: [member],
      state: null,
      revision: 0,
      chat: [],
      events: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await rooms.insertOne(room);
    const cookie = await createBrowserSession(request, room._id, member);
    return Response.json(
      { room: publicRoom(room), playerId: member.id, token, role: "player" },
      { status: 201, headers: { "Set-Cookie": cookie } }
    );
  } catch (error) {
    return apiError(error);
  }
}
