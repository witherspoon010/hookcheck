"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { VideoPlayer, type PlayerHandle } from "./VideoPlayer";
import { NOTE_MAX, REACTIONS, reactionMeta, type ReactionType } from "@/lib/reactions";
import { formatTime, type Provider } from "@/lib/video";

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
            body: JSON.stringify({ type, t, viewerId: getViewerId() }),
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
        onPlayingChange={(p) => {
          setPlaying(p);
          if (p) setHasPlayed(true);
        }}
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
