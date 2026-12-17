"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { VideoPlayer, type PlayerHandle } from "./VideoPlayer";
import { NOTE_MAX, REACTIONS, reactionMeta, type ReactionType } from "@/lib/reactions";
import { formatTime, type Provider } from "@/lib/video";
import { COMPLETION_SHARE, PARTICIPANT_ID_RE } from "@/lib/viewers";

interface Props {
  projectId: string;
  provider: Provider;
  videoId: string;
  videoHash: string | null;
}

interface LoggedReaction {
  localId: string;
  serverId?: number;
  type: ReactionType;
  t: number;
  note?: string;
  failed?: boolean;
}

interface PanelIds {
  participantId: string | null;
  studyId: string | null;
  sessionId: string | null;
}

/**
 * Paid-panel ids from the link, e.g. Prolific's
 * ?PROLIFIC_PID={{%PROLIFIC_PID%}}&STUDY_ID={{%STUDY_ID%}}&SESSION_ID={{%SESSION_ID%}}.
 * `?pid=` works for panels other than Prolific. Missing or malformed values are null.
 */
function readPanelIds(): PanelIds {
  const p = new URLSearchParams(window.location.search);
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const v = p.get(k)?.trim();
      if (v && PARTICIPANT_ID_RE.test(v)) return v;
    }
    return null;
  };
  return {
    participantId: pick("PROLIFIC_PID", "pid", "participant"),
    studyId: pick("STUDY_ID"),
    sessionId: pick("SESSION_ID"),
  };
}

/** Watch progress, kept in localStorage so a reload doesn't lose it. */
interface Progress {
  covered: Set<number>; // whole seconds of video actually played
  furthest: number;
  pauses: number;
  skips: number; // forward jumps of more than a couple of seconds
  duration: number;
}

function loadProgress(projectId: string): Progress {
  try {
    const raw = JSON.parse(localStorage.getItem(`hookcheck:progress:${projectId}`) ?? "null");
    if (raw && Array.isArray(raw.covered))
      return {
        covered: new Set(raw.covered.filter((n: unknown) => Number.isInteger(n))),
        furthest: Number(raw.furthest) || 0,
        pauses: Number(raw.pauses) || 0,
        skips: Number(raw.skips) || 0,
        duration: Number(raw.duration) || 0,
      };
  } catch {}
  return { covered: new Set(), furthest: 0, pauses: 0, skips: 0, duration: 0 };
}

function saveProgress(projectId: string, p: Progress) {
  try {
    localStorage.setItem(
      `hookcheck:progress:${projectId}`,
      JSON.stringify({ ...p, covered: [...p.covered] })
    );
  } catch {}
}

/** Follow-up form link with the viewer's panel ids filled in or appended. */
function buildFollowupUrl(url: string, ids: PanelIds): string {
  const fill = (s: string) =>
    s
      .replaceAll("{PID}", encodeURIComponent(ids.participantId ?? ""))
      .replaceAll("{STUDY_ID}", encodeURIComponent(ids.studyId ?? ""))
      .replaceAll("{SESSION_ID}", encodeURIComponent(ids.sessionId ?? ""));
  if (url.includes("{PID}")) return fill(url);
  try {
    const u = new URL(url);
    if (ids.participantId && !u.searchParams.has("PROLIFIC_PID")) u.searchParams.set("PROLIFIC_PID", ids.participantId);
    if (ids.studyId && !u.searchParams.has("STUDY_ID")) u.searchParams.set("STUDY_ID", ids.studyId);
    if (ids.sessionId && !u.searchParams.has("SESSION_ID")) u.searchParams.set("SESSION_ID", ids.sessionId);
    return u.toString();
  } catch {
    return url;
  }
}

type EndState =
  | { kind: "none" }
  | { kind: "missed"; share: number; firstGap: number }
  | { kind: "done"; followupUrl: string | null; completionCode: string | null }
  | { kind: "error" };

/** Persistent anonymous viewer id: same browser = same viewer across visits and projects. */
function getViewerId(): string {
  const KEY = "hookcheck:viewerId";
  let id = localStorage.getItem(KEY) ?? localStorage.getItem("hookcheck:session"); // migrate v1 key
  if (!id) id = crypto.randomUUID().replace(/-/g, "");
  localStorage.setItem(KEY, id);
  return id;
}

export function WatchClient({ projectId, provider, videoId, videoHash }: Props) {
  const player = useRef<PlayerHandle>(null);
  const noteInput = useRef<HTMLInputElement>(null);
  const [playing, setPlaying] = useState(false);
  const [hasPlayed, setHasPlayed] = useState(false);
  const [log, setLog] = useState<LoggedReaction[]>([]);
  const [active, setActive] = useState<string | null>(null); // localId the note bar targets
  const [noteDraft, setNoteDraft] = useState("");
  const [pulse, setPulse] = useState<ReactionType | null>(null);
  const [error, setError] = useState<string | null>(null);
  // localId -> promise of server id, so a note typed before the POST returns still attaches.
  const pending = useRef(new Map<string, Promise<number | undefined>>());
  const [focusNoteFor, setFocusNoteFor] = useState<string | null>(null);

  // ---- Paid-panel identity and watch progress --------------------------------
  const ids = useRef<PanelIds>({ participantId: null, studyId: null, sessionId: null });
  const [panelIds, setPanelIds] = useState<PanelIds>({ participantId: null, studyId: null, sessionId: null });
  const progress = useRef<Progress | null>(null);
  const lastT = useRef<number | null>(null);
  const ended = useRef(false);
  const completing = useRef(false);
  const [end, setEnd] = useState<EndState>({ kind: "none" });

  useEffect(() => {
    ids.current = readPanelIds();
    setPanelIds(ids.current);
    progress.current = loadProgress(projectId);
  }, [projectId]);

  const progressBody = useCallback(
    (completed: boolean) => {
      const p = progress.current!;
      return JSON.stringify({
        viewerId: getViewerId(),
        ...ids.current,
        duration: p.duration,
        watchedSeconds: p.covered.size,
        furthest: p.furthest,
        pauses: p.pauses,
        skips: p.skips,
        completed,
      });
    },
    []
  );

  const sendProgress = useCallback(
    async (completed = false) => {
      if (!progress.current || progress.current.covered.size === 0) return null; // never started watching
      saveProgress(projectId, progress.current);
      const res = await fetch(`/api/projects/${projectId}/progress`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: progressBody(completed),
        keepalive: true,
      });
      if (!res.ok) throw new Error("Couldn't save progress");
      return (await res.json()) as { completed: boolean; followupUrl?: string | null; completionCode?: string | null };
    },
    [projectId, progressBody]
  );

  /** Called whenever the viewer might have finished: show the end card, or tell them what they missed. */
  const checkEnd = useCallback(async () => {
    const p = progress.current;
    if (!p || !p.duration || completing.current) return;
    const total = Math.max(1, Math.floor(p.duration));
    const share = Math.min(1, p.covered.size / total);
    const atEnd = ended.current || p.furthest >= p.duration - 5;
    if (!atEnd) return;
    if (share < COMPLETION_SHARE) {
      if (!ended.current) return;
      let firstGap = 0;
      while (p.covered.has(firstGap) && firstGap < total) firstGap++;
      setEnd({ kind: "missed", share, firstGap });
      return;
    }
    completing.current = true;
    try {
      const data = await sendProgress(true);
      if (data?.completed)
        setEnd({ kind: "done", followupUrl: data.followupUrl ?? null, completionCode: data.completionCode ?? null });
      else completing.current = false;
    } catch {
      completing.current = false;
      setEnd({ kind: "error" });
    }
  }, [sendProgress]);

  // Sample the playhead twice a second while playing: which seconds were watched,
  // how far they got, and whether they jumped ahead.
  useEffect(() => {
    if (!playing) {
      lastT.current = null;
      return;
    }
    ended.current = false;
    const sample = setInterval(async () => {
      const p = progress.current;
      const pl = player.current;
      if (!p || !pl) return;
      const t = await pl.getCurrentTime();
      if (!p.duration) p.duration = (await pl.getDuration()) || 0;
      if (lastT.current !== null && t - lastT.current > 2.5) p.skips++;
      lastT.current = t;
      p.covered.add(Math.floor(t));
      p.furthest = Math.max(p.furthest, t);
      checkEnd();
    }, 500);
    const beat = setInterval(() => sendProgress().catch(() => {}), 10_000);
    return () => {
      clearInterval(sample);
      clearInterval(beat);
    };
  }, [playing, sendProgress, checkEnd]);

  // Last-gasp save when the tab is hidden or closed.
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === "visible" || !progress.current?.covered.size) return;
      saveProgress(projectId, progress.current);
      navigator.sendBeacon?.(`/api/projects/${projectId}/progress`, progressBody(false));
    };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", flush);
    };
  }, [projectId, progressBody]);

  const onPlayingChange = useCallback(
    async (p: boolean) => {
      setPlaying(p);
      if (p) {
        setHasPlayed(true);
        setEnd((e) => (e.kind === "missed" || e.kind === "error" ? { kind: "none" } : e));
        return;
      }
      // Count real pauses, not the stop at the end of the video.
      const pr = progress.current;
      const t = (await player.current?.getCurrentTime()) ?? 0;
      if (pr && pr.covered.size > 0 && !ended.current && (!pr.duration || t < pr.duration - 1)) pr.pauses++;
      sendProgress().catch(() => {});
    },
    [sendProgress]
  );

  // Focus after the input has re-rendered as enabled (focusing a disabled input is a no-op).
  useLayoutEffect(() => {
    if (focusNoteFor && focusNoteFor === active) noteInput.current?.focus();
  }, [focusNoteFor, active]);

  const react = useCallback(
    async (type: ReactionType) => {
      const t = await player.current?.getCurrentTime() ?? 0;
      const localId = crypto.randomUUID();
      setLog((l) => [{ localId, type, t }, ...l].slice(0, 50));
      setActive(localId);
      setNoteDraft("");
      setPulse(type);
      setTimeout(() => setPulse((p) => (p === type ? null : p)), 350);
      // 💡 Note jumps straight into typing; other buttons leave focus alone so
      // the viewer can keep tapping. Focusing an input never pauses the iframe.
      setFocusNoteFor(type === "note" ? localId : null);

      const p = (async () => {
        try {
          const res = await fetch(`/api/projects/${projectId}/reactions`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ type, t, viewerId: getViewerId(), ...ids.current }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Failed to save");
          setLog((l) => l.map((r) => (r.localId === localId ? { ...r, serverId: data.id } : r)));
          setError(null);
          return data.id as number;
        } catch (e) {
          setLog((l) => l.map((r) => (r.localId === localId ? { ...r, failed: true } : r)));
          setError((e as Error).message);
          return undefined;
        }
      })();
      pending.current.set(localId, p);
      await p;
    },
    [projectId]
  );

  const saveNote = useCallback(async () => {
    const target = log.find((r) => r.localId === active);
    const note = noteDraft.trim();
    if (!target || !note) return;
    setLog((l) => l.map((r) => (r.localId === target.localId ? { ...r, note } : r)));
    setActive(null);
    setNoteDraft("");
    noteInput.current?.blur();
    const serverId = target.serverId ?? (await pending.current.get(target.localId));
    if (!serverId) return; // creation failed; nothing to attach to
    await fetch(`/api/reactions/${serverId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note, viewerId: getViewerId() }),
    }).catch(() => setError("Couldn't save the note"));
  }, [active, log, noteDraft]);

  // Keyboard shortcuts 1–4 (only when not typing, and only when the page,
  // not the video iframe, has focus).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || e.metaKey || e.ctrlKey || e.altKey) return;
      const r = REACTIONS.find((x) => x.key === e.key);
      if (r) {
        e.preventDefault();
        react(r.type);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [react]);

  const target = log.find((r) => r.localId === active);

  return (
    <div className="space-y-5">
      <VideoPlayer
        ref={player}
        provider={provider}
        videoId={videoId}
        videoHash={videoHash}
        onReady={(d) => {
          if (progress.current && d) progress.current.duration = d;
        }}
        onPlayingChange={onPlayingChange}
        onEnded={() => {
          ended.current = true;
          checkEnd();
        }}
      />

      <EndCard
        end={end}
        isPanel={!!panelIds.participantId}
        ids={panelIds}
        onJump={(t) => player.current?.seekTo(t)}
        onRetry={() => checkEnd()}
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {REACTIONS.map((r) => (
          <button
            key={r.type}
            type="button"
            onClick={(e) => {
              // Drop focus so a reflexive Space (pause habit) doesn't re-fire the button.
              e.currentTarget.blur();
              react(r.type);
            }}
            className={`group flex flex-col items-center justify-center gap-1 rounded-2xl border px-3 py-5 text-zinc-100 transition active:scale-95 ${r.bg} ${
              pulse === r.type ? `scale-95 ring-4 ${r.ring}` : ""
            }`}
          >
            <span className="text-4xl leading-none">{r.emoji}</span>
            <span className="text-sm font-semibold">{r.label}</span>
            <kbd className="text-[10px] text-zinc-500">press {r.key}</kbd>
          </button>
        ))}
      </div>

      {/* Note bar: always rendered so layout doesn't jump; never auto-focuses except for 💡 */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveNote();
        }}
        className={`flex items-center gap-2 rounded-xl border border-white/10 bg-zinc-900/70 p-2 transition ${
          target ? "opacity-100" : "opacity-50"
        }`}
      >
        <span className="shrink-0 rounded-lg bg-white/5 px-2 py-1 font-mono text-xs text-zinc-300">
          {target ? `${reactionMeta(target.type).emoji} ${formatTime(target.t)}` : "--:--"}
        </span>
        <input
          ref={noteInput}
          value={noteDraft}
          onChange={(e) => setNoteDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setActive(null);
              setNoteDraft("");
              e.currentTarget.blur();
            }
          }}
          disabled={!target}
          maxLength={NOTE_MAX}
          placeholder={target ? "Optional quick note… (Enter to save, Esc to skip)" : "Tap a reaction to add an optional note"}
          className="min-w-0 flex-1 bg-transparent px-1 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none disabled:cursor-not-allowed"
        />
        <button
          type="submit"
          disabled={!target || !noteDraft.trim()}
          className="shrink-0 rounded-lg bg-white/10 px-3 py-1.5 text-sm font-medium text-zinc-100 hover:bg-white/20 disabled:opacity-40"
        >
          Save
        </button>
      </form>

      <div className="flex items-center justify-between text-xs text-zinc-500">
        <span>
          {!hasPlayed
            ? "Press play, then tap a reaction whenever you feel it. The video keeps playing."
            : playing
              ? "● Playing: reactions are stamped to the current second."
              : "Paused: reactions still stamp the current position."}
        </span>
        {error && <span className="text-red-400">{error}</span>}
      </div>

      {log.length > 0 && (
        <div className="rounded-xl border border-white/10 bg-zinc-900/40 p-3">
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-zinc-500">
            Your reactions ({log.length})
          </div>
          <ul className="max-h-48 space-y-1 overflow-y-auto text-sm">
            {log.map((r) => (
              <li key={r.localId} className="flex items-center gap-2 text-zinc-300">
                <span className="font-mono text-xs text-zinc-500">{formatTime(r.t)}</span>
                <span>{reactionMeta(r.type).emoji}</span>
                <span className="truncate">{r.note ?? reactionMeta(r.type).label}</span>
                {r.failed && <span className="text-xs text-red-400">not saved</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function EndCard({
  end,
  isPanel,
  ids,
  onJump,
  onRetry,
}: {
  end: EndState;
  isPanel: boolean;
  ids: PanelIds;
  onJump: (t: number) => void;
  onRetry: () => void;
}) {
  const [copied, setCopied] = useState(false);
  if (end.kind === "none") return null;

  if (end.kind === "error")
    return (
      <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200">
        We couldn&apos;t confirm that you finished. Check your connection, then{" "}
        <button type="button" onClick={onRetry} className="underline">
          try again
        </button>
        .
      </div>
    );

  if (end.kind === "missed") {
    // Only paid viewers are held to the "watch it all" rule; everyone else just sees nothing.
    if (!isPanel) return null;
    return (
      <div className="rounded-2xl border border-yellow-500/40 bg-yellow-500/10 p-4 text-sm text-yellow-100">
        <p className="font-semibold">Almost there: you&apos;ve watched {Math.round(end.share * 100)}% of the video.</p>
        <p className="mt-1 text-yellow-100/80">Please watch the parts you skipped to finish and get your completion code.</p>
        <button
          type="button"
          onClick={() => onJump(end.firstGap)}
          className="mt-3 rounded-lg bg-yellow-400/20 px-3 py-1.5 font-medium hover:bg-yellow-400/30"
        >
          Jump to the first part you missed ({formatTime(end.firstGap)})
        </button>
      </div>
    );
  }

  const { followupUrl, completionCode } = end;
  return (
    <div className="rounded-2xl border border-green-500/40 bg-green-500/10 p-5 text-zinc-100">
      <p className="text-lg font-semibold">Thanks for watching!</p>
      {followupUrl ? (
        <>
          <p className="mt-1 text-sm text-zinc-300">One last step: a few short questions about the video.</p>
          <a
            href={buildFollowupUrl(followupUrl, ids)}
            className="mt-3 inline-block rounded-xl bg-green-500 px-4 py-2 font-semibold text-black hover:bg-green-400"
          >
            Continue to the questions →
          </a>
        </>
      ) : completionCode ? (
        <>
          <p className="mt-1 text-sm text-zinc-300">Your completion code:</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="rounded-lg bg-black/40 px-3 py-2 font-mono text-lg tracking-wider">{completionCode}</code>
            <button
              type="button"
              onClick={() => navigator.clipboard?.writeText(completionCode).then(() => setCopied(true))}
              className="rounded-lg bg-white/10 px-3 py-2 text-sm hover:bg-white/20"
            >
              {copied ? "Copied" : "Copy"}
            </button>
            {isPanel && (
              <a
                href={`https://app.prolific.com/submissions/complete?cc=${encodeURIComponent(completionCode)}`}
                className="rounded-lg bg-green-500 px-3 py-2 text-sm font-semibold text-black hover:bg-green-400"
              >
                Return to Prolific →
              </a>
            )}
          </div>
        </>
      ) : (
        <p className="mt-1 text-sm text-zinc-300">Your reactions are saved. You can close this tab.</p>
      )}
    </div>
  );
}
