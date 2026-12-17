"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { Provider } from "@/lib/video";

export interface PlayerHandle {
  /** Current playback position in seconds. Never pauses the video. */
  getCurrentTime(): Promise<number>;
  getDuration(): Promise<number>;
  seekTo(seconds: number, play?: boolean): void;
}

interface Props {
  provider: Provider;
  videoId: string;
  videoHash?: string | null;
  onReady?: (duration: number) => void;
  onPlayingChange?: (playing: boolean) => void;
  onEnded?: () => void;
}

let ytApiPromise: Promise<void> | null = null;
function loadYouTubeApi(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise((resolve) => {
    const w = window as unknown as { onYouTubeIframeAPIReady?: () => void };
    const prev = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.async = true;
    document.head.appendChild(s);
  });
  return ytApiPromise;
}

type Impl = {
  getCurrentTime(): Promise<number>;
  getDuration(): Promise<number>;
  seekTo(s: number, play?: boolean): void;
  destroy(): void;
};

export const VideoPlayer = forwardRef<PlayerHandle, Props>(function VideoPlayer(
  { provider, videoId, videoHash, onReady, onPlayingChange, onEnded },
  ref
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const implRef = useRef<Impl | null>(null);
  const cbRef = useRef({ onReady, onPlayingChange, onEnded });
  cbRef.current = { onReady, onPlayingChange, onEnded };

  useImperativeHandle(ref, () => ({
    getCurrentTime: () => implRef.current?.getCurrentTime() ?? Promise.resolve(0),
    getDuration: () => implRef.current?.getDuration() ?? Promise.resolve(0),
    seekTo: (s, play = true) => implRef.current?.seekTo(s, play),
  }));

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    // Mount the player into a child we own, so React never fights the iframe swap.
    const mount = document.createElement("div");
    mount.className = "absolute inset-0 h-full w-full";
    host.appendChild(mount);

    if (provider === "youtube") {
      loadYouTubeApi().then(() => {
        if (cancelled) return;
        const player = new window.YT.Player(mount, {
          videoId,
          width: "100%",
          height: "100%",
          playerVars: { rel: 0, playsinline: 1, modestbranding: 1 },
          events: {
            onReady: () => cbRef.current.onReady?.(player.getDuration() || 0),
            onStateChange: (e: YT.OnStateChangeEvent) => {
              cbRef.current.onPlayingChange?.(e.data === window.YT.PlayerState.PLAYING);
              if (e.data === window.YT.PlayerState.ENDED) cbRef.current.onEnded?.();
            },
          },
        });
        implRef.current = {
          getCurrentTime: async () => player.getCurrentTime?.() ?? 0,
          getDuration: async () => player.getDuration?.() ?? 0,
          seekTo: (s, play) => {
            player.seekTo(s, true);
            if (play) player.playVideo();
          },
          destroy: () => player.destroy(),
        };
      });
    } else {
      import("@vimeo/player").then(({ default: VimeoPlayer }) => {
        if (cancelled) return;
        const iframe = document.createElement("iframe");
        const params = new URLSearchParams({ dnt: "1", playsinline: "1", title: "0", byline: "0", portrait: "0" });
        if (videoHash) params.set("h", videoHash);
        iframe.src = `https://player.vimeo.com/video/${videoId}?${params}`;
        iframe.allow = "autoplay; fullscreen; picture-in-picture";
        iframe.allowFullscreen = true;
        iframe.className = "absolute inset-0 h-full w-full";
        mount.appendChild(iframe);
        const player = new VimeoPlayer(iframe);
        player.ready().then(async () => cbRef.current.onReady?.(await player.getDuration()));
        player.on("play", () => cbRef.current.onPlayingChange?.(true));
        player.on("pause", () => cbRef.current.onPlayingChange?.(false));
        player.on("ended", () => {
          cbRef.current.onPlayingChange?.(false);
          cbRef.current.onEnded?.();
        });
        implRef.current = {
          getCurrentTime: () => player.getCurrentTime(),
          getDuration: () => player.getDuration(),
          seekTo: (s, play) => {
            player.setCurrentTime(s).then(() => (play ? player.play() : undefined)).catch(() => {});
          },
          destroy: () => void player.destroy().catch(() => {}),
        };
      });
    }

    return () => {
      cancelled = true;
      implRef.current?.destroy();
      implRef.current = null;
      mount.remove();
    };
  }, [provider, videoId, videoHash]);

  return (
    <div
      ref={hostRef}
      className="relative aspect-video w-full overflow-hidden rounded-2xl bg-black ring-1 ring-white/10"
    />
  );
});
