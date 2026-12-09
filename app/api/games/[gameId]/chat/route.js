import { randomUUID } from "node:crypto";
import {
  apiError,
  fail,
  findRoom,
  memberFromRequest,
  roomsCollection,
} from "../../../../../lib/multiplayer.js";

export const runtime = "nodejs";

export async function POST(request, { params }) {
  try {
    const { gameId } = await params;
    const room = await findRoom(gameId);
    const member = await memberFromRequest(room, request);
    if (room.status === "finished" || room.status === "archived") fail("La messagerie est fermée.");
    const body = await request.json();
    const text = String(body.text || "")
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .trim()
      .slice(0, 500);
    if (!text) fail("Le message est vide.");
    const message = { id: randomUUID(), playerId: member.id, playerName: member.name, text, at: Date.now() };
    const rooms = await roomsCollection();
    await rooms.updateOne(
      { _id: room._id, revision: room.revision },
      {
        $push: {
          chat: { $each: [message], $slice: -300 },
          events: { $each: [{ type: "game:chat", at: message.at, message }], $slice: -500 },
        },
        $set: { updatedAt: message.at },
      }
    );
    return Response.json({ message }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
