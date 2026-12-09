import { makeResults } from "../../../../lib/multiplayer.js";
import { getDatabase } from "../../../../lib/mongodb.js";

export const runtime = "nodejs";

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const rooms = (await getDatabase()).collection("rooms");
    const now = Date.now();
    const expired = await rooms
      .find({
        status: "running",
        lifecycle: { $ne: "archived" },
        $or: [{ gameEndsAt: { $lte: now } }, { turnDeadlineAt: { $lte: now } }],
      })
      .limit(100)
      .toArray();
    let processed = 0;
    for (const room of expired) {
      if (room.gameEndsAt && room.gameEndsAt <= now) {
        await rooms.updateOne(
          { _id: room._id, status: "running", revision: room.revision },
          {
            $set: {
              status: "finished",
              finishedAt: now,
              finishReason: "time-limit",
              results: makeResults(room.state, room.players),
              "state.status": "finished",
              "state.finishedAt": now,
              turnDeadlineAt: null,
              updatedAt: now,
            },
            $inc: { revision: 1 },
          }
        );
      } else if (room.turnDeadlineAt && room.turnDeadlineAt <= now && room.state?.players?.length) {
        const state = room.state;
        let next = state.activePlayer;
        for (let index = 0; index < state.players.length; index += 1) {
          next = (next + 1) % state.players.length;
          if (!state.players[next].isAbandoned) break;
        }
        state.activePlayer = next;
        state.turnNumber = (Number(state.turnNumber) || 0) + 1;
        state.syncRevision = room.revision + 1;
        await rooms.updateOne(
          { _id: room._id, status: "running", revision: room.revision },
          {
            $set: {
              state,
              revision: room.revision + 1,
              turnDeadlineAt: room.settings.turnDurationSeconds
                ? now + room.settings.turnDurationSeconds * 1000
                : null,
              updatedAt: now,
            },
            $push: {
              events: {
                $each: [{ type: "game:turn-timeout", at: now, revision: room.revision + 1 }],
                $slice: -500,
              },
            },
          }
        );
      }
      processed += 1;
    }
    return Response.json({ processed });
  } catch (error) {
    console.error("Cron maintenance failed:", { name: error?.name || "Error" });
    return Response.json({ error: "Maintenance failed" }, { status: 500 });
  }
}
