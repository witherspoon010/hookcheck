import { PARTICIPANT_ID_RE } from "./viewers";
import type { ViewerIdentity } from "./db";

export const VIEWER_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

const idOrNull = (v: unknown) => (typeof v === "string" && PARTICIPANT_ID_RE.test(v) ? v : null);

/** Panel ids (e.g. Prolific PROLIFIC_PID / STUDY_ID / SESSION_ID) sent by the watch page. Bad values are dropped. */
export function parseIdentity(body: Record<string, unknown> | null): ViewerIdentity {
  return {
    participantId: idOrNull(body?.participantId),
    studyId: idOrNull(body?.studyId),
    sessionId: idOrNull(body?.sessionId),
  };
}

/** A finite number within [0, max], or null. */
export function num(v: unknown, max: number): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? v : null;
}
