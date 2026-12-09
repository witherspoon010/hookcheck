import { NextResponse } from "next/server";
import { countViewers, getProjectByResultsId, listReactions } from "@/lib/db";

export async function GET(_req: Request, ctx: RouteContext<"/api/results/[id]">) {
  const { id } = await ctx.params;
  const project = await getProjectByResultsId(id);
  if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(
    { reactions: await listReactions(project.id), viewers: await countViewers(project.id) },
    { headers: { "Cache-Control": "no-store" } }
  );
}
