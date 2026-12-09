"use client";

import { useState } from "react";
import { parseVideoUrl } from "@/lib/video";

export function CreateProjectForm() {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string; resultsId: string } | null>(null);

  const urlOk = !url || !!parseVideoUrl(url);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, url }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong");
      setCreated(data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (created) {
    const origin = window.location.origin;
    return (
      <div className="space-y-4 rounded-2xl border border-white/10 bg-zinc-900/60 p-6">
        <div className="text-lg font-semibold">✅ “{title}” is ready</div>
        <LinkRow
          label="Viewer link"
          hint="Send this to your test audience."
          href={`${origin}/watch/${created.id}`}
        />
        <LinkRow
          label="Results heatmap link"
          hint="Keep this one private. Anyone with it can see every reaction and note."
          href={`${origin}/results/${created.resultsId}`}
        />
        <button
          type="button"
          onClick={() => {
            setCreated(null);
            setTitle("");
            setUrl("");
          }}
          className="text-sm text-zinc-400 underline-offset-4 hover:text-zinc-200 hover:underline"
        >
          Create another project
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-white/10 bg-zinc-900/60 p-6">
      <label className="block space-y-1.5">
        <span className="text-sm font-medium text-zinc-300">Project title</span>
        <input
          required
          maxLength={120}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Episode 12, rough cut v3"
          className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2.5 text-zinc-100 placeholder:text-zinc-600 focus:border-white/30 focus:outline-none"
        />
      </label>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium text-zinc-300">YouTube or Vimeo URL</span>
        <input
          required
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://youtu.be/… or https://vimeo.com/…"
          className={`w-full rounded-xl border bg-zinc-950 px-3.5 py-2.5 text-zinc-100 placeholder:text-zinc-600 focus:outline-none ${
            urlOk ? "border-white/10 focus:border-white/30" : "border-red-500/60"
          }`}
        />
        <span className="block text-xs text-zinc-500">
          Unlisted is fine. Private videos and videos with embedding disabled won’t play.
        </span>
      </label>
      {error && <p className="text-sm text-red-400">{error}</p>}
      <button
        type="submit"
        disabled={busy || !urlOk}
        className="w-full rounded-xl bg-white px-4 py-2.5 font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
      >
        {busy ? "Creating…" : "Create project"}
      </button>
    </form>
  );
}

function LinkRow({ label, hint, href }: { label: string; hint: string; href: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-1.5">
      <div className="text-sm font-medium text-zinc-300">{label}</div>
      <div className="flex gap-2">
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="min-w-0 flex-1 truncate rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2.5 font-mono text-sm text-zinc-200 hover:border-white/30"
        >
          {href}
        </a>
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(href);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="shrink-0 rounded-xl bg-white/10 px-3.5 text-sm font-medium hover:bg-white/20"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="text-xs text-zinc-500">{hint}</p>
    </div>
  );
}
