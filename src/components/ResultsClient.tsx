"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { VideoPlayer, type PlayerHandle } from "./VideoPlayer";
import { REACTIONS, reactionMeta, type Reaction } from "@/lib/reactions";
import { formatTime, type Provider } from "@/lib/video";
import type { ViewerSummary } from "@/lib/viewers";
import { PanelSettings, ViewerTable } from "./PanelTools";

interface Props {
  projectId: string;
  resultsId: string;
  followupUrl: string | null;
  completionCode: string | null;
  provider: Provider;
  videoId: string;
  videoHash: string | null;
  initialReactions: Reaction[];
  initialViewers: ViewerSummary[];
}

const STACK = ["hooked", "confused", "slow"] as const; // bottom → top
type BarType = (typeof STACK)[number];
const BUCKET_SECONDS = 3;
const COLORS: Record<string, string> = { hooked: "#22c55e", slow: "#ef4444", confused: "#eab308" };

function without(p: Record<number, boolean>, key: number) {
  const next = { ...p };
  delete next[key];
  return next;
}

export function ResultsClient(props: Props) {
  const player = useRef<PlayerHandle>(null);
  const [allReactions, setReactions] = useState(props.initialReactions);
  const [viewerList, setViewerList] = useState(props.initialViewers);
  // Optimistic exclude toggles, so the timeline reacts before the next poll.
  const [pendingExclude, setPendingExclude] = useState<Record<number, boolean>>({});
  const viewerRows = useMemo(
    () => viewerList.map((v) => (v.viewer in pendingExclude ? { ...v, excluded: pendingExclude[v.viewer] } : v)),
    [viewerList, pendingExclude]
  );
  const excludedSet = useMemo(() => new Set(viewerRows.filter((v) => v.excluded).map((v) => v.viewer)), [viewerRows]);
  const reactions = useMemo(() => allReactions.filter((r) => !excludedSet.has(r.viewer)), [allReactions, excludedSet]);
  // Everyone who started watching or tapped, minus exclusions. Non-tappers count too.
  const viewers = viewerRows.length - excludedSet.size;
  const finished = viewerRows.filter((v) => v.completed && !v.excluded).length;

  const toggleExclude = async (viewer: number, excluded: boolean) => {
    setPendingExclude((p) => ({ ...p, [viewer]: excluded }));
    const res = await fetch(`/api/results/${props.resultsId}/viewers`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ viewer, excluded }),
    }).catch(() => null);
    if (!res?.ok) {
      setPendingExclude((p) => without(p, viewer));
      return;
    }
    setViewerList((l) => l.map((v) => (v.viewer === viewer ? { ...v, excluded } : v)));
    setPendingExclude((p) => without(p, viewer));
  };
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(0);

  // Live-ish updates: poll every 5s while the tab is visible.
  useEffect(() => {
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      const res = await fetch(`/api/results/${props.resultsId}`, { cache: "no-store" }).catch(() => null);
      if (!res?.ok) return;
      const data = await res.json();
      setReactions(data.reactions);
      setViewerList(data.viewers);
    };
    const id = setInterval(tick, 5000);
    return () => clearInterval(id);
  }, [props.resultsId]);

  // Playhead.
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(async () => setNow((await player.current?.getCurrentTime()) ?? 0), 250);
    return () => clearInterval(id);
  }, [playing]);

  const maxT = reactions.reduce((m, r) => Math.max(m, r.t), 0);
  const span = Math.max(duration, maxT + 1, 1);

  // Fixed 3-second buckets. Each bar counts UNIQUE viewers per reaction type in
  // that window, so one viewer mashing a button counts once, not ten times.
  const { buckets, peak } = useMemo(() => {
    const count = Math.max(1, Math.ceil(span / BUCKET_SECONDS));
    const sets = Array.from({ length: count }, () => ({
      hooked: new Set<number>(),
      slow: new Set<number>(),
      confused: new Set<number>(),
    }));
    for (const r of reactions) {
      if (r.type === "note") continue;
      const i = Math.min(count - 1, Math.floor(r.t / BUCKET_SECONDS));
      sets[i][r.type as BarType].add(r.viewer);
    }
    const b = sets.map((x) => ({ hooked: x.hooked.size, slow: x.slow.size, confused: x.confused.size }));
    const peak = Math.max(1, ...b.map((x) => x.hooked + x.slow + x.confused));
    return { buckets: b, peak };
  }, [reactions, span]);
  const bucketSize = BUCKET_SECONDS;

  // Legend: how many distinct viewers used each reaction at least once.
  const totals = useMemo(() => {
    const t: Record<string, Set<number>> = { hooked: new Set(), slow: new Set(), confused: new Set(), note: new Set() };
    for (const r of reactions) t[r.type].add(r.viewer);
    return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.size])) as Record<string, number>;
  }, [reactions]);

  // The single worst/best moments, so the editor knows where to look first.
  const spikes = useMemo(
    () =>
      (["hooked", "slow", "confused"] as const)
        .map((type) => {
          let best = -1;
          let bestN = 0;
          buckets.forEach((b, i) => {
            if (b[type] > bestN) {
              bestN = b[type];
              best = i;
            }
          });
          return best >= 0 ? { type, t: best * bucketSize, n: bestN } : null;
        })
        .filter((x): x is { type: "hooked" | "slow" | "confused"; t: number; n: number } => !!x),
    [buckets, bucketSize]
  );

  const notes = reactions.filter((r) => r.note || r.type === "note");
  const seek = (t: number) => {
    player.current?.seekTo(t);
    setNow(t);
  };
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="space-y-6">
      <VideoPlayer
        ref={player}
        provider={props.provider}
        videoId={props.videoId}
        videoHash={props.videoHash}
        onReady={(d) => setDuration(d)}
        onPlayingChange={setPlaying}
      />

      {/* Timeline */}
      <section className="rounded-2xl border border-white/10 bg-zinc-900/50 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-zinc-200">Reaction timeline</h2>
          <div className="flex flex-wrap gap-3 text-xs text-zinc-400">
            {REACTIONS.filter((r) => r.type !== "note").map((r) => (
              <span key={r.type} className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: r.color }} />
                {r.label} <span className="text-zinc-500">({totals[r.type]})</span>
              </span>
            ))}
            <span className="text-zinc-500">
              · {viewers} viewer{viewers === 1 ? "" : "s"}
              {finished > 0 ? ` (${finished} finished)` : ""}
              {excludedSet.size > 0 ? `, ${excludedSet.size} excluded` : ""} · bars = unique viewers per 3s
            </span>
          </div>
        </div>

        <div className="relative">
          <div className={`flex h-36 items-end ${buckets.length > 150 ? "" : "gap-px"}`}>
            {buckets.map((b, i) => {
              const total = b.hooked + b.slow + b.confused;
              const start = i * bucketSize;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => seek(start)}
                  title={`${formatTime(start)}–${formatTime(start + bucketSize)} (unique viewers)  🔥${b.hooked} 😴${b.slow} 🤔${b.confused}`}
                  className="group flex h-full flex-1 flex-col-reverse rounded-t-sm hover:bg-white/5"
                >
                  {total > 0 &&
                    STACK.map((type) =>
                      b[type] ? (
                        <span
                          key={type}
                          className="block w-full first:rounded-b-none last:rounded-t-sm opacity-90 group-hover:opacity-100"
                          style={{ height: `${(b[type] / peak) * 100}%`, background: COLORS[type] }}
                        />
                      ) : null
                    )}
                </button>
              );
            })}
          </div>
          {/* playhead */}
          <div
            className="pointer-events-none absolute inset-y-0 w-0.5 bg-white/70"
            style={{ left: `${Math.min(100, (now / span) * 100)}%` }}
          />
          {/* note markers */}
          <div className="relative mt-1 h-3">
            {notes.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => seek(n.t)}
                title={`${formatTime(n.t)} ${n.note ?? ""}`}
                className="absolute top-0 h-3 w-1.5 -translate-x-1/2 rounded-full bg-blue-400 hover:bg-blue-300"
                style={{ left: `${(n.t / span) * 100}%` }}
              />
            ))}
          </div>
        </div>
        <div className="mt-1 flex justify-between font-mono text-[10px] text-zinc-500">
          {ticks.map((f) => (
            <span key={f}>{formatTime(f * span)}</span>
          ))}
        </div>
        {reactions.length === 0 && (
          <p className="mt-3 text-center text-sm text-zinc-500">
            No reactions yet. Share the viewer link; this page refreshes every few seconds.
          </p>
        )}
      </section>

      {spikes.length > 0 && (
        <section className="grid gap-3 sm:grid-cols-3">
          {spikes.map((s) => (
            <button
              key={s.type}
              type="button"
              onClick={() => seek(s.t)}
              className="rounded-xl border border-white/10 bg-zinc-900/50 p-3 text-left hover:border-white/25"
            >
              <div className="text-xs text-zinc-500">Biggest {reactionMeta(s.type).label.toLowerCase()} spike</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-xl">{reactionMeta(s.type).emoji}</span>
                <span className="font-mono text-lg text-zinc-100">{formatTime(s.t)}</span>
                <span className="text-xs text-zinc-500">
                  {s.n} of {viewers} viewer{viewers === 1 ? "" : "s"}
                </span>
              </div>
            </button>
          ))}
        </section>
      )}

      {/* Notes */}
      <section className="rounded-2xl border border-white/10 bg-zinc-900/50 p-4">
        <h2 className="mb-3 text-sm font-semibold text-zinc-200">
          Notes <span className="font-normal text-zinc-500">({notes.length})</span>
        </h2>
        {notes.length === 0 ? (
          <p className="text-sm text-zinc-500">No notes yet.</p>
        ) : (
          <ul className="divide-y divide-white/5">
            {notes.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => seek(n.t)}
                  className="flex w-full items-start gap-3 rounded-lg px-2 py-2.5 text-left hover:bg-white/5"
                >
                  <span className="mt-0.5 rounded bg-white/5 px-1.5 py-0.5 font-mono text-xs text-zinc-300">
                    {formatTime(n.t)}
                  </span>
                  <span className="text-base leading-6">{reactionMeta(n.type).emoji}</span>
                  <span className={`text-sm leading-6 ${n.note ? "text-zinc-200" : "italic text-zinc-500"}`}>
                    {n.note ?? "(note button pressed, no text)"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ViewerTable resultsId={props.resultsId} viewers={viewerRows} onToggle={toggleExclude} />

      <PanelSettings
        projectId={props.projectId}
        resultsId={props.resultsId}
        followupUrl={props.followupUrl}
        completionCode={props.completionCode}
      />
    </div>
  );
}
