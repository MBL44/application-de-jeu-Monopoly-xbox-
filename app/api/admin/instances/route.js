import { makeResults, roomsCollection, apiError, fail } from "../../../../lib/multiplayer.js";

export const runtime = "nodejs";

function authorized(request) {
  const secret = process.env.ADMIN_SECRET || process.env.CRON_SECRET;
  return Boolean(secret && request.headers.get("authorization") === `Bearer ${secret}`);
}

export async function GET(request) {
  if (!authorized(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const rooms = await roomsCollection();
    const instances = await rooms
      .find(
        {},
        {
          projection: {
            _id: 1,
            code: 1,
            status: 1,
            lifecycle: 1,
            settings: 1,
            players: 1,
            state: 1,
            revision: 1,
            createdAt: 1,
            startedAt: 1,
            pausedAt: 1,
            archivedAt: 1,
            updatedAt: 1,
          },
        }
      )
      .sort({ updatedAt: -1 })
      .limit(200)
      .toArray();
    return Response.json({
      instances: instances.map((room) => ({
        gameId: room._id,
        code: room.code,
        status: room.status,
        lifecycle: room.lifecycle || "active",
        visibility: room.settings.visibility,
        playerCount: room.players.filter((player) => player.role === "player" && !player.abandoned).length,
        revision: room.revision,
        mode: room.settings.mode,
        createdAt: room.createdAt,
        startedAt: room.startedAt || null,
        pausedAt: room.pausedAt || null,
        archivedAt: room.archivedAt || null,
        updatedAt: room.updatedAt,
      })),
    });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request) {
  if (!authorized(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = await request.json();
    const gameId = String(body.gameId || "").trim();
    const action = String(body.action || "").trim();
    if (!gameId || !["pause", "resume", "close", "archive"].includes(action)) {
      fail("Instance ou action invalide.");
    }
    const rooms = await roomsCollection();
    const room = await rooms.findOne({ _id: gameId });
    if (!room) fail("Cette instance est introuvable.", 404);
    const now = Date.now();
    let update;
    if (action === "pause") {
      if (room.status !== "running") fail("Seule une partie en cours peut être suspendue.", 409);
      update = {
        $set: {
          status: "paused",
          lifecycle: "paused",
          pausedAt: now,
          turnDeadlineAt: null,
          updatedAt: now,
          "state.status": "paused",
        },
        $inc: { revision: 1 },
      };
    } else if (action === "resume") {
      if (room.status !== "paused") fail("Cette partie n'est pas suspendue.", 409);
      update = {
        $set: {
          status: "running",
          lifecycle: "active",
          pausedAt: null,
          updatedAt: now,
          "state.status": "running",
          turnDeadlineAt: room.settings.turnDurationSeconds
            ? now + room.settings.turnDurationSeconds * 1000
            : null,
        },
        $inc: { revision: 1 },
      };
    } else if (action === "close") {
      if (room.status === "archived" || room.status === "finished")
        fail("Cette partie est déjà clôturée.", 409);
      update = {
        $set: {
          status: "finished",
          lifecycle: "closed",
          finishedAt: now,
          finishReason: "administrator-close",
          results: makeResults(room.state, room.players),
          "state.status": "finished",
          "state.finishedAt": now,
          turnDeadlineAt: null,
          updatedAt: now,
        },
        $inc: { revision: 1 },
      };
    } else {
      if (!["finished", "closed"].includes(room.status) && room.lifecycle !== "closed") {
        fail("Clôturez la partie avant de l'archiver.", 409);
      }
      update = {
        $set: {
          status: "archived",
          lifecycle: "archived",
          archivedAt: now,
          updatedAt: now,
          "state.status": "finished",
        },
        $inc: { revision: 1 },
      };
    }
    await rooms.updateOne({ _id: gameId, revision: room.revision }, update);
    const updated = await rooms.findOne({ _id: gameId });
    return Response.json({
      instance: updated && {
        gameId: updated._id,
        status: updated.status,
        lifecycle: updated.lifecycle,
        revision: updated.revision,
        pausedAt: updated.pausedAt || null,
        finishedAt: updated.finishedAt || null,
        archivedAt: updated.archivedAt || null,
      },
    });
  } catch (error) {
    return apiError(error);
  }
}
