import {
  apiError,
  fail,
  findRoom,
  makeResults,
  memberFromRequest,
  playerWealth,
  publicRoom,
  roomsCollection,
  validGameState,
} from "../../../../lib/multiplayer.js";

export const runtime = "nodejs";

export async function GET(request, { params }) {
  try {
    const { gameId } = await params;
    const room = await findRoom(gameId);
    const token = request.headers.get("authorization") || "";
    const code = new URL(request.url).searchParams.get("code")?.toUpperCase();
    if (token || request.headers.get("cookie")) await memberFromRequest(room, request);
    else if (!room.settings.allowSpectators || code !== room.code)
      fail("Cette partie n'est pas accessible sans jeton.", 401);
    return Response.json({
      room: publicRoom(room),
      state: room.state,
      revision: room.revision,
      chat: (room.chat || []).slice(-50),
    });
  } catch (error) {
    return apiError(error);
  }
}

export async function PATCH(request, { params }) {
  try {
    const { gameId } = await params;
    const room = await findRoom(gameId);
    const member = await memberFromRequest(room, request);
    if (room.lifecycle === "archived") fail("Cette instance est archivée.", 409);
    if (room.status !== "running") fail("Cette partie n'est pas en cours.", 409);
    const body = await request.json();
    const baseRevision = Number(request.headers.get("if-match") || body.baseRevision);
    if (!Number.isSafeInteger(baseRevision) || baseRevision !== room.revision) {
      return Response.json(
        { error: "État concurrent", state: room.state, revision: room.revision },
        { status: 409 }
      );
    }
    if (!validGameState(room, body.state)) fail("L'état envoyé est invalide.");
    const revision = room.revision + 1;
    const state = { ...body.state, settings: room.settings, status: "running", syncRevision: revision };
    const now = Date.now();
    const reachedTarget =
      room.settings.targetWealth > 0 &&
      state.players.some((player) => playerWealth(state, player) >= room.settings.targetWealth);
    if (reachedTarget) {
      state.status = "finished";
      state.finishedAt = now;
    }
    const rooms = await roomsCollection();
    const result = await rooms.updateOne(
      {
        _id: room._id,
        status: "running",
        revision: baseRevision,
        "players.id": member.id,
        "players.abandoned": { $ne: true },
      },
      {
        $set: {
          state,
          revision,
          updatedAt: now,
          ...(reachedTarget
            ? {
                status: "finished",
                finishedAt: now,
                finishReason: "wealth-target",
                results: makeResults(state, room.players),
                turnDeadlineAt: null,
              }
            : {}),
          ...(!reachedTarget
            ? {
                turnDeadlineAt: room.settings.turnDurationSeconds
                  ? now + room.settings.turnDurationSeconds * 1000
                  : null,
              }
            : {}),
        },
        $push: {
          events: { $each: [{ type: "game:updated", at: now, playerId: member.id, revision }], $slice: -500 },
        },
      }
    );
    if (result.modifiedCount !== 1) {
      const latest = await findRoom(room._id);
      return Response.json(
        { error: "État concurrent", state: latest.state, revision: latest.revision },
        { status: 409 }
      );
    }
    return Response.json({ gameId: room._id, revision, finished: reachedTarget });
  } catch (error) {
    return apiError(error);
  }
}
