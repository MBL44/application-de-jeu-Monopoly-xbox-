import {
  apiError,
  findRoom,
  memberFromRequest,
  removeBrowserSessionMembership,
  publicRoom,
  roomsCollection,
} from "../../../../../lib/multiplayer.js";

export const runtime = "nodejs";

export async function POST(request, { params }) {
  try {
    const { gameId } = await params;
    const room = await findRoom(gameId);
    const member = await memberFromRequest(room, request);
    const rooms = await roomsCollection();
    if (room.status === "waiting") {
      const players = room.players.filter((player) => player.id !== member.id);
      const hostPlayerId = member.id === room.hostPlayerId ? players[0]?.id || null : room.hostPlayerId;
      if (!players.length) {
        await rooms.deleteOne({ _id: room._id, status: "waiting", revision: room.revision });
        await removeBrowserSessionMembership(request, room._id);
        return Response.json({ gameId: room._id, deleted: true });
      }
      await rooms.updateOne(
        { _id: room._id, status: "waiting", revision: room.revision },
        {
          $set: { players, hostPlayerId, updatedAt: Date.now() },
          $inc: { revision: 1 },
        }
      );
    } else if (room.status === "running") {
      const state = room.state;
      const player = state.players.find((item) => item.id === member.id);
      if (player) {
        player.balance = 0;
        player.isAbandoned = true;
        for (const [propertyId, ownerId] of Object.entries(state.owners || {})) {
          if (ownerId === player.id) {
            delete state.owners[propertyId];
            delete state.buildings[propertyId];
            delete state.mortgages[propertyId];
            delete state.installments[propertyId];
          }
        }
      }
      await rooms.updateOne(
        { _id: room._id, status: "running", revision: room.revision },
        {
          $set: {
            state,
            "players.$[player].abandoned": true,
            "players.$[player].connected": false,
            updatedAt: Date.now(),
          },
          $inc: { revision: 1 },
        },
        { arrayFilters: [{ "player.id": member.id }] }
      );
    }
    await removeBrowserSessionMembership(request, room._id);
    return Response.json({ room: publicRoom(await findRoom(room._id)) });
  } catch (error) {
    return apiError(error);
  }
}
