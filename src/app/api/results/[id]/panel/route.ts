import { NextResponse } from "next/server";
import { getProjectByResultsId, setPanelSettings } from "@/lib/db";

/** Save the end-of-video destination: a follow-up form URL and/or a completion code. */
export async function PUT(req: Request, ctx: RouteContext<"/api/results/[id]/panel">) {
  const { id } = await ctx.params;
  const project = await getProjectByResultsId(id);
  if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;

  const rawUrl = typeof body?.followupUrl === "string" ? body.followupUrl.trim() : "";
  const rawCode = typeof body?.completionCode === "string" ? body.completionCode.trim() : "";

  let followupUrl: string | null = null;
  if (rawUrl) {
    try {
      const u = new URL(rawUrl);
      if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error();
      if (rawUrl.length > 1000) throw new Error();
      followupUrl = rawUrl;
    } catch {
      return NextResponse.json({ error: "The follow-up link must be a full http(s) URL." }, { status: 400 });
    }
  }
  if (rawCode && !/^[A-Za-z0-9_-]{1,40}$/.test(rawCode))
    return NextResponse.json({ error: "The completion code can only contain letters, numbers, - and _." }, { status: 400 });

  await setPanelSettings(project.id, { followupUrl, completionCode: rawCode || null });
  return NextResponse.json({ followupUrl, completionCode: rawCode || null });
}
