import { NextResponse } from "next/server";
import { setReactionNote } from "@/lib/db";
import { NOTE_MAX } from "@/lib/reactions";

export async function PATCH(req: Request, ctx: RouteContext<"/api/reactions/[rid]">) {
  const { rid } = await ctx.params;
  const id = Number(rid);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const sessionId = typeof body?.sessionId === "string" ? body.sessionId : "";
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, NOTE_MAX) || null : null;
  if (!Number.isInteger(id) || !sessionId)
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const ok = setReactionNote(id, sessionId, note);
  return ok
    ? NextResponse.json({ ok: true })
    : NextResponse.json({ error: "Not found" }, { status: 404 });
}
