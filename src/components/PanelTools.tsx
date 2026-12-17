"use client";

import { useState, useSyncExternalStore } from "react";
import { formatTime } from "@/lib/video";
import { watchedShare, type ViewerSummary } from "@/lib/viewers";

const noSubscribe = () => () => {};

/** Prolific study setup: the link to paste into Prolific, and where viewers go when they finish. */
export function PanelSettings(props: {
  projectId: string;
  resultsId: string;
  followupUrl: string | null;
  completionCode: string | null;
}) {
  const origin = useSyncExternalStore(noSubscribe, () => window.location.origin, () => "");
  const [followupUrl, setFollowupUrl] = useState(props.followupUrl ?? "");
  const [completionCode, setCompletionCode] = useState(props.completionCode ?? "");
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const studyUrl = `${origin}/watch/${props.projectId}?PROLIFIC_PID={{%PROLIFIC_PID%}}&STUDY_ID={{%STUDY_ID%}}&SESSION_ID={{%SESSION_ID%}}`;
  const configured = !!(props.followupUrl || props.completionCode);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch(`/api/results/${props.resultsId}/panel`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ followupUrl, completionCode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't save");
      setFollowupUrl(data.followupUrl ?? "");
      setCompletionCode(data.completionCode ?? "");
      setStatus({ ok: true, msg: "Saved." });
    } catch (err) {
      setStatus({ ok: false, msg: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <details open={configured} className="rounded-2xl border border-white/10 bg-zinc-900/50 p-4">
      <summary className="cursor-pointer text-sm font-semibold text-zinc-200">
        Paid viewer panel (Prolific) {configured && <span className="ml-1 font-normal text-green-400">· on</span>}
      </summary>
      <div className="mt-4 space-y-4 text-sm">
        <div>
          <p className="text-zinc-400">
            1. Use this as the Prolific <b>study URL</b>. Each viewer&apos;s Prolific ID is then saved with their taps and
            watch progress. (Prolific&apos;s &quot;URL parameters&quot; option adds the same thing for you.)
          </p>
          <input
            readOnly
            value={studyUrl}
            onFocus={(e) => e.currentTarget.select()}
            className="mt-2 w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs text-zinc-200"
          />
        </div>
        <form onSubmit={save} className="space-y-3">
          <p className="text-zinc-400">
            2. What viewers see once they&apos;ve watched at least 90% of the video. Nothing is shown before that.
          </p>
          <label className="block">
            <span className="text-zinc-300">Follow-up form link (optional)</span>
            <input
              value={followupUrl}
              onChange={(e) => setFollowupUrl(e.target.value)}
              placeholder="https://tally.so/r/abc123"
              className="mt-1 w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-zinc-100"
            />
            <span className="mt-1 block text-xs text-zinc-500">
              PROLIFIC_PID, STUDY_ID and SESSION_ID are added to the link automatically (or put {"{PID}"} where you
              want the ID). Put the Prolific completion code on the form&apos;s last page, so viewers can&apos;t skip
              the questions.
            </span>
          </label>
          <label className="block">
            <span className="text-zinc-300">Completion code (only used when there&apos;s no form)</span>
            <input
              value={completionCode}
              onChange={(e) => setCompletionCode(e.target.value)}
              placeholder="C1A2B3C4"
              className="mt-1 w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-zinc-100"
            />
          </label>
          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-white/10 px-3 py-1.5 font-medium text-zinc-100 hover:bg-white/20 disabled:opacity-40"
            >
              {busy ? "Saving…" : "Save"}
            </button>
            {status && <span className={status.ok ? "text-green-400" : "text-red-400"}>{status.msg}</span>}
          </div>
        </form>
      </div>
    </details>
  );
}

/** Every viewer, including those who never tapped, with an exclude switch and a CSV export. */
export function ViewerTable(props: {
  resultsId: string;
  viewers: ViewerSummary[];
  onToggle: (viewer: number, excluded: boolean) => void;
}) {
  const { viewers } = props;
  const excluded = viewers.filter((v) => v.excluded).length;
  return (
    <section className="rounded-2xl border border-white/10 bg-zinc-900/50 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-zinc-200">
          Viewers <span className="font-normal text-zinc-500">({viewers.length}{excluded ? `, ${excluded} excluded` : ""})</span>
        </h2>
        <a
          href={`/api/results/${props.resultsId}/viewers.csv`}
          className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-white/20"
        >
          Download CSV
        </a>
      </div>
      {viewers.length === 0 ? (
        <p className="text-sm text-zinc-500">No viewers yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-zinc-500">
              <tr className="border-b border-white/5">
                <th className="py-2 pr-3 font-medium">#</th>
                <th className="py-2 pr-3 font-medium">Participant</th>
                <th className="py-2 pr-3 font-medium" title="Share of the video actually played">Watched</th>
                <th className="py-2 pr-3 font-medium">Furthest</th>
                <th className="py-2 pr-3 font-medium" title="Times they jumped ahead">Skips</th>
                <th className="py-2 pr-3 font-medium">Taps</th>
                <th className="py-2 pr-3 font-medium" title="Most taps within any 3 seconds of video">Burst</th>
                <th className="py-2 pr-3 font-medium">Finished</th>
                <th className="py-2 font-medium">Exclude</th>
              </tr>
            </thead>
            <tbody>
              {viewers.map((v) => {
                const share = watchedShare(v);
                return (
                  <tr key={v.viewer} className={`border-b border-white/5 ${v.excluded ? "text-zinc-600 line-through" : "text-zinc-300"}`}>
                    <td className="py-1.5 pr-3 font-mono">{v.viewer}</td>
                    <td className="py-1.5 pr-3 font-mono">{v.participantId ?? <span className="text-zinc-600">-</span>}</td>
                    <td className="py-1.5 pr-3">{share === null ? <span className="text-zinc-600" title="No watch data: tapped before progress tracking existed, or progress never reached the server">n/a</span> : `${Math.round(share * 100)}%`}</td>
                    <td className="py-1.5 pr-3 font-mono">{v.duration === null ? "-" : formatTime(v.furthest)}</td>
                    <td className={`py-1.5 pr-3 ${v.skips > 0 ? "text-yellow-400" : ""}`}>{v.skips}</td>
                    <td className="py-1.5 pr-3">{v.taps}</td>
                    <td className={`py-1.5 pr-3 ${v.maxTapsIn3s > 5 ? "text-red-400" : ""}`}>{v.maxTapsIn3s}</td>
                    <td className="py-1.5 pr-3">{v.completed ? "✓" : ""}</td>
                    <td className="py-1.5 no-underline">
                      <input
                        type="checkbox"
                        checked={v.excluded}
                        onChange={(e) => props.onToggle(v.viewer, e.target.checked)}
                        aria-label={`Exclude viewer ${v.viewer}`}
                        className="accent-red-500"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-zinc-500">
        Excluded viewers are left out of the timeline and counts but kept in the CSV. Decide your exclusion rules before
        you look at the timeline.
      </p>
    </section>
  );
}
