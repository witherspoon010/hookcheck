import { NextResponse } from "next/server";
import { getProjectByResultsId, setViewerExcluded } from "@/lib/db";

/** Exclude a viewer from the heatmap (or include them again). Their data is kept. */
export async function PATCH(req: Request, ctx: RouteContext<"/api/results/[id]/viewers">) {
  const { id } = await ctx.params;
  const project = await getProjectByResultsId(id);
  if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const viewer = body?.viewer;
  if (typeof viewer !== "number" || !Number.isInteger(viewer) || viewer < 1 || typeof body?.excluded !== "boolean")
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const ok = await setViewerExcluded(project.id, viewer, body.excluded);
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "No such viewer" }, { status: 404 });
}
