import { NextResponse } from "next/server";
import { getProjectByResultsId, getResults } from "@/lib/db";

export async function GET(_req: Request, ctx: RouteContext<"/api/results/[id]">) {
  const { id } = await ctx.params;
  const project = await getProjectByResultsId(id);
  if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(await getResults(project.id), { headers: { "Cache-Control": "no-store" } });
}
