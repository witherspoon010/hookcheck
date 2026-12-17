/** Per-viewer summary sent to the results page. Never contains the raw viewer id. */
export interface ViewerSummary {
  /** Stable per-project number, in order of first appearance. Matches Reaction.viewer. */
  viewer: number;
  participantId: string | null;
  studyId: string | null;
  sessionId: string | null;
  firstSeen: string;
  lastSeen: string;
  /** null for viewers from before progress tracking existed (they only have taps). */
  duration: number | null;
  watchedSeconds: number;
  furthest: number;
  pauses: number;
  skips: number;
  completed: boolean;
  excluded: boolean;
  taps: number;
  hooked: number;
  slow: number;
  confused: number;
  note: number;
  /** Most taps this viewer made inside any 3 seconds of video (burst check). */
  maxTapsIn3s: number;
}

/** Share of the video actually played (0-1), or null if unknown. */
export function watchedShare(v: Pick<ViewerSummary, "duration" | "watchedSeconds">): number | null {
  if (!v.duration || v.duration <= 0) return null;
  return Math.min(1, v.watchedSeconds / Math.ceil(v.duration));
}

/** Completion rule used by the watch page and the server: 90% of the video played. */
export const COMPLETION_SHARE = 0.9;

/** Accepts Prolific ids (24 hex chars) and similar ids from other panels. */
export const PARTICIPANT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
