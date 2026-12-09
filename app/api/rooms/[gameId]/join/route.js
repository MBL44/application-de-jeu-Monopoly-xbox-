import { randomUUID } from "node:crypto";
import {
  apiError,
  cleanName,
  createBrowserSession,
  fail,
  findRoom,
  makeToken,
  publicRoom,
  roomsCollection,
  tokenDigest,
} from "../../../../../lib/multiplayer.js";

export const runtime = "nodejs";

export async function POST(request, { params }) {
  try {
    const { gameId } = await params;
    const body = await request.json();
    const room = await findRoom(gameId);
    if (room.status !== "waiting" || room.lifecycle === "archived")
      fail("Cette partie n'accepte plus de joueurs.", 409);
    const name = cleanName(body.name);
    const playerCount = room.players.filter((player) => player.role === "player" && !player.abandoned).length;
    if (playerCount + room.settings.aiPlayers >= room.settings.maxPlayers)
      fail("Cette partie n'a plus de place.", 409);
    if (
      room.players.some(
        (player) => player.name.toLocaleLowerCase("fr-FR") === name.toLocaleLowerCase("fr-FR")
      )
    ) {
      fail("Ce pseudonyme est déjà utilisé dans cette partie.", 409);
    }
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
    const result = await rooms.updateOne(
      { _id: room._id, status: "waiting", revision: room.revision },
      { $push: { players: member }, $set: { updatedAt: Date.now() }, $inc: { revision: 1 } }
    );
    if (result.modifiedCount !== 1) fail("Le salon vient d'être modifié; réessayez.", 409);
    const cookie = await createBrowserSession(request, room._id, member);
    return Response.json(
      { room: publicRoom(await findRoom(room._id)), playerId: member.id, token, role: "player" },
      { headers: { "Set-Cookie": cookie } }
    );
  } catch (error) {
    return apiError(error);
  }
}
