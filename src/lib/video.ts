export type Provider = "youtube" | "vimeo";

export interface ParsedVideo {
  provider: Provider;
  videoId: string;
  /** Vimeo unlisted privacy hash (the `h` param), if any. */
  hash?: string;
}

/** Parse a YouTube or Vimeo URL. Returns null if unsupported. */
export function parseVideoUrl(raw: string): ParsedVideo | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\.|^m\./, "");

  if (host === "youtu.be") {
    const id = url.pathname.slice(1).split("/")[0];
    return isYtId(id) ? { provider: "youtube", videoId: id } : null;
  }
  if (host === "youtube.com" || host === "youtube-nocookie.com" || host === "music.youtube.com") {
    const v = url.searchParams.get("v");
    if (v && isYtId(v)) return { provider: "youtube", videoId: v };
    const m = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})/);
    return m ? { provider: "youtube", videoId: m[1] } : null;
  }

  if (host === "vimeo.com" || host === "player.vimeo.com") {
    // vimeo.com/123456789, vimeo.com/123456789/abcdef1234 (unlisted),
    // player.vimeo.com/video/123456789?h=abcdef1234, vimeo.com/channels/x/123456789
    const parts = url.pathname.split("/").filter(Boolean);
    const idx = parts.findIndex((p) => /^\d+$/.test(p));
    if (idx === -1) return null;
    const videoId = parts[idx];
    const next = parts[idx + 1];
    const hash = url.searchParams.get("h") || (next && /^[a-f0-9]{6,}$/i.test(next) ? next : undefined);
    return { provider: "vimeo", videoId, hash: hash || undefined };
  }
  return null;
}

function isYtId(s: string | undefined): s is string {
  return !!s && /^[A-Za-z0-9_-]{11}$/.test(s);
}

export function formatTime(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(h ? 2 : 2, "0");
  const ss = String(sec).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
