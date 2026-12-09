import { NextResponse } from "next/server";
import { createProject } from "@/lib/db";
import { parseVideoUrl } from "@/lib/video";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { title?: unknown; url?: unknown } | null;
  const title = typeof body?.title === "string" ? body.title.trim().slice(0, 120) : "";
  const url = typeof body?.url === "string" ? body.url.trim() : "";
  if (!title) return NextResponse.json({ error: "Give the project a title." }, { status: 400 });
  const parsed = parseVideoUrl(url);
  if (!parsed) {
    return NextResponse.json(
      { error: "That doesn't look like a YouTube or Vimeo video URL." },
      { status: 400 }
    );
  }
  const p = await createProject({ title, url, ...parsed });
  return NextResponse.json({ id: p.id, resultsId: p.resultsId }, { status: 201 });
}
