import { NextResponse } from "next/server";
import { addReaction, getProject, touchViewer, viewerRate } from "@/lib/db";
import { parseIdentity, VIEWER_ID_RE } from "@/lib/validate";
import { NOTE_MAX, REACTION_TYPES } from "@/lib/reactions";

const MAX_PER_MINUTE = 40;
const MAX_TOTAL = 500;

export async function POST(req: Request, ctx: RouteContext<"/api/projects/[id]/reactions">) {
  const { id } = await ctx.params;
  const project = await getProject(id);
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const type = body?.type;
  const t = body?.t;
  const viewerId = body?.viewerId;
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, NOTE_MAX) || null : null;

  if (typeof type !== "string" || !REACTION_TYPES.includes(type))
    return NextResponse.json({ error: "Bad reaction type" }, { status: 400 });
  if (typeof t !== "number" || !Number.isFinite(t) || t < 0 || t > 60 * 60 * 12)
    return NextResponse.json({ error: "Bad timestamp" }, { status: 400 });
  if (typeof viewerId !== "string" || !VIEWER_ID_RE.test(viewerId))
    return NextResponse.json({ error: "Bad viewer id" }, { status: 400 });

  const rate = await viewerRate(id, viewerId);
  if (rate.lastMinute >= MAX_PER_MINUTE || rate.total >= MAX_TOTAL)
    return NextResponse.json({ error: "Easy there, too many reactions." }, { status: 429 });

  await touchViewer(id, viewerId, parseIdentity(body));
  const reactionId = await addReaction({ projectId: id, type, t: Math.round(t * 10) / 10, note, viewerId });
  return NextResponse.json({ id: reactionId }, { status: 201 });
}
