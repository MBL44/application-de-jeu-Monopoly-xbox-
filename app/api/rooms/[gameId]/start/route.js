import {
  apiError,
  fail,
  findRoom,
  makeGameState,
  memberFromRequest,
  publicRoom,
  roomsCollection,
} from "../../../../../lib/multiplayer.js";

export const runtime = "nodejs";

export async function POST(request, { params }) {
  try {
    const { gameId } = await params;
    const room = await findRoom(gameId);
    const member = await memberFromRequest(room, request);
    if (member.id !== room.hostPlayerId) fail("Seul l'hôte peut lancer la partie.", 403);
    if (room.status !== "waiting") fail("Cette partie est déjà lancée ou suspendue.", 409);
    const humans = room.players.filter((player) => player.role === "player" && !player.abandoned).length;
    if (humans + room.settings.aiPlayers < 2) fail("Ajoutez au moins un autre joueur ou un pion IA.");
    if (humans + room.settings.aiPlayers > room.settings.maxPlayers)
      fail("La table dépasse le nombre de places.");
    const startedAt = Date.now();
    const state = makeGameState(room);
    const rooms = await roomsCollection();
    const result = await rooms.updateOne(
      { _id: room._id, status: "waiting", revision: room.revision },
      {
        $set: {
          status: "running",
          state,
          startedAt,
          turnDeadlineAt: room.settings.turnDurationSeconds
            ? startedAt + room.settings.turnDurationSeconds * 1000
            : null,
          gameEndsAt: room.settings.gameDurationMinutes
            ? startedAt + room.settings.gameDurationMinutes * 60000
            : null,
          updatedAt: startedAt,
        },
        $inc: { revision: 1 },
        $push: {
          events: { $each: [{ type: "game:started", at: startedAt, playerId: member.id }], $slice: -500 },
        },
      }
    );
    if (result.modifiedCount !== 1) fail("Le salon vient d'être modifié; réessayez.", 409);
    const updated = await findRoom(room._id);
    return Response.json({ room: publicRoom(updated) });
  } catch (error) {
    return apiError(error);
  }
}
