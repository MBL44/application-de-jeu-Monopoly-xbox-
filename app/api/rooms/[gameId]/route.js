import {
  apiError,
  cleanSettings,
  findRoom,
  memberFromRequest,
  publicRoom,
  roomsCollection,
} from "../../../../lib/multiplayer.js";

export const runtime = "nodejs";

export async function GET(request, { params }) {
  try {
    const { gameId } = await params;
    const room = await findRoom(gameId);
    const authorization = request.headers.get("authorization") || "";
    if (authorization || request.headers.get("cookie")) await memberFromRequest(room, request);
    else if (new URL(request.url).searchParams.get("code")?.toUpperCase() !== room.code) {
      return Response.json({ error: "Un code d'invitation valide est requis." }, { status: 401 });
    }
    return Response.json({ room: publicRoom(room) });
  } catch (error) {
    return apiError(error);
  }
}

export async function PATCH(request, { params }) {
  try {
    const { gameId } = await params;
    const room = await findRoom(gameId);
    const member = await memberFromRequest(room, request);
    if (member.id !== room.hostPlayerId)
      return Response.json({ error: "Seul l'hôte peut modifier les réglages." }, { status: 403 });
    if (room.status !== "waiting")
      return Response.json({ error: "Les réglages sont verrouillés après le lancement." }, { status: 409 });
    const settings = cleanSettings((await request.json()).settings);
    const playerCount = room.players.filter((player) => player.role === "player" && !player.abandoned).length;
    if (settings.aiPlayers + playerCount > settings.maxPlayers) {
      return Response.json(
        { error: "Le nombre de joueurs et de pions IA dépasse les places disponibles." },
        { status: 400 }
      );
    }
    const rooms = await roomsCollection();
    const result = await rooms.updateOne(
      { _id: room._id, status: "waiting", revision: room.revision },
      {
        $set: { settings, updatedAt: Date.now() },
        $inc: { revision: 1 },
      }
    );
    if (result.modifiedCount !== 1)
      return Response.json({ error: "Le salon a changé; rechargez ses réglages." }, { status: 409 });
    return Response.json({ room: publicRoom(await findRoom(room._id)) });
  } catch (error) {
    return apiError(error);
  }
}
