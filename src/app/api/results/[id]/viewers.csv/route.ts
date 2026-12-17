import { getProjectByResultsId, getResults } from "@/lib/db";
import { watchedShare } from "@/lib/viewers";

/** One row per viewer, for matching against Prolific submissions and follow-up answers. */
export async function GET(_req: Request, ctx: RouteContext<"/api/results/[id]/viewers.csv">) {
  const { id } = await ctx.params;
  const project = await getProjectByResultsId(id);
  if (!project) return new Response("Not found", { status: 404 });
  const { viewers, reactions } = await getResults(project.id);

  const notesBy = new Map<number, string[]>();
  for (const r of reactions)
    if (r.note) (notesBy.get(r.viewer) ?? notesBy.set(r.viewer, []).get(r.viewer)!).push(`${r.t.toFixed(1)}s ${r.note}`);

  const header = [
    "viewer", "participant_id", "study_id", "session_id", "excluded", "first_seen_utc", "last_seen_utc",
    "video_seconds", "watched_seconds", "watched_pct", "furthest_second", "completed", "pauses", "skips_ahead",
    "taps", "hooked", "slow", "confused", "note", "max_taps_in_3s", "notes",
  ];
  const rows = viewers.map((v) => {
    const share = watchedShare(v);
    return [
      v.viewer, v.participantId, v.studyId, v.sessionId, v.excluded, v.firstSeen, v.lastSeen,
      v.duration === null ? "" : Math.round(v.duration), v.duration === null ? "" : v.watchedSeconds,
      share === null ? "" : Math.round(share * 100), v.duration === null ? "" : v.furthest, v.completed,
      v.pauses, v.skips, v.taps, v.hooked, v.slow, v.confused, v.note, v.maxTapsIn3s,
      (notesBy.get(v.viewer) ?? []).join(" | "),
    ];
  });
  const csv = [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
  const name = project.title.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "hookcheck";
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}-viewers.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  // Viewer notes are free text: stop spreadsheets from running them as formulas.
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
