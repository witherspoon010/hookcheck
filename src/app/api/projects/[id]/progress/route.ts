import { NextResponse } from "next/server";
import { getProject, recordProgress } from "@/lib/db";
import { num, parseIdentity, VIEWER_ID_RE } from "@/lib/validate";
import { COMPLETION_SHARE } from "@/lib/viewers";

const MAX_SECONDS = 60 * 60 * 12;

/**
 * Watch-progress heartbeat from the viewer page (also sent with navigator.sendBeacon
 * when the tab closes). Lets the results page count viewers who never tap, and
 * hands out the end-of-video destination once the viewer has watched enough.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/projects/[id]/progress">) {
  const { id } = await ctx.params;
  const project = await getProject(id);
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  // sendBeacon posts text/plain, so parse the body as text rather than trusting the content type.
  const body = (await req.text().then(JSON.parse).catch(() => null)) as Record<string, unknown> | null;
  const viewerId = body?.viewerId;
  if (typeof viewerId !== "string" || !VIEWER_ID_RE.test(viewerId))
    return NextResponse.json({ error: "Bad viewer id" }, { status: 400 });

  const duration = num(body?.duration, MAX_SECONDS);
  const watchedSeconds = num(body?.watchedSeconds, MAX_SECONDS);
  const furthest = num(body?.furthest, MAX_SECONDS);
  const pauses = num(body?.pauses, 100_000);
  const skips = num(body?.skips, 100_000);
  if (duration === null || watchedSeconds === null || furthest === null || pauses === null || skips === null)
    return NextResponse.json({ error: "Bad progress" }, { status: 400 });

  // The client claims completion; we re-check its numbers. (A determined viewer can still
  // fake them, but the completion code is no longer sitting in the page source.)
  const wantsCompletion =
    body?.completed === true && duration > 0 && watchedSeconds >= COMPLETION_SHARE * Math.floor(duration);

  const completed = await recordProgress(id, viewerId, parseIdentity(body), {
    duration,
    watchedSeconds: Math.min(Math.round(watchedSeconds), Math.ceil(duration) || Math.round(watchedSeconds)),
    furthest: Math.round(furthest * 10) / 10,
    pauses: Math.round(pauses),
    skips: Math.round(skips),
    completed: wantsCompletion,
  });

  return NextResponse.json(
    completed
      ? { completed: true, followupUrl: project.followupUrl, completionCode: project.completionCode }
      : { completed: false },
    { headers: { "Cache-Control": "no-store" } }
  );
}
