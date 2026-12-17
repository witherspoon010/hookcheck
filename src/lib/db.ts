import "server-only";
import { neon } from "@neondatabase/serverless";
import { customAlphabet } from "nanoid";
import type { Provider } from "./video";
import type { Reaction } from "./reactions";
import type { ViewerSummary } from "./viewers";
import { SCHEMA } from "./schema.mjs";

/**
 * Postgres via DATABASE_URL.
 * - Neon (production / Vercel): @neondatabase/serverless HTTP driver, one round trip per query,
 *   no connection pool to exhaust on serverless.
 * - localhost URL (local dev / tests): plain `pg` Pool, so you can develop against a local Postgres.
 */
type Query = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;

const g = globalThis as unknown as { __hookcheckQuery?: Query; __hookcheckSchema?: Promise<void> };

function makeQuery(): Query {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Add your Neon connection string to .env.local (local) or the Vercel project's Environment Variables."
    );
  }
  const host = new URL(url).hostname;
  if (host === "localhost" || host === "127.0.0.1") {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Pool } = require("pg") as typeof import("pg");
    const pool = new Pool({ connectionString: url });
    return async (text, params) => (await pool.query(text, params as unknown[])).rows;
  }
  const sql = neon(url);
  return async (text, params) => (await sql.query(text, params ?? [])) as never;
}

async function q<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]> {
  const query = (g.__hookcheckQuery ??= makeQuery());
  await (g.__hookcheckSchema ??= ensureSchema(query).catch((e) => {
    g.__hookcheckSchema = undefined; // retry on next request
    throw e;
  }));
  return query<T>(text, params);
}

// Idempotent; runs once per server instance. Also available as `npm run db:migrate`.
async function ensureSchema(query: Query) {
  for (const stmt of SCHEMA) await query(stmt);
}

const viewerLinkId = customAlphabet("23456789abcdefghjkmnpqrstuvwxyz", 10);
const secretId = customAlphabet("23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ", 24);

export interface Project {
  id: string;
  resultsId: string;
  title: string;
  url: string;
  provider: Provider;
  videoId: string;
  videoHash: string | null;
  /** Paid panels: where viewers go after finishing (follow-up form). */
  followupUrl: string | null;
  /** Paid panels: Prolific completion code shown after finishing (when no follow-up form). */
  completionCode: string | null;
}

const projectCols = `id, results_id AS "resultsId", title, url, provider,
  video_id AS "videoId", video_hash AS "videoHash",
  followup_url AS "followupUrl", completion_code AS "completionCode"`;

export async function createProject(input: {
  title: string;
  url: string;
  provider: Provider;
  videoId: string;
  videoHash?: string;
}): Promise<Project> {
  const rows = await q<Project>(
    `INSERT INTO projects (id, results_id, title, url, provider, video_id, video_hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${projectCols}`,
    [viewerLinkId(), secretId(), input.title, input.url, input.provider, input.videoId, input.videoHash ?? null]
  );
  return rows[0];
}

export async function getProject(id: string): Promise<Project | undefined> {
  return (await q<Project>(`SELECT ${projectCols} FROM projects WHERE id = $1`, [id]))[0];
}

export async function getProjectByResultsId(resultsId: string): Promise<Project | undefined> {
  return (await q<Project>(`SELECT ${projectCols} FROM projects WHERE results_id = $1`, [resultsId]))[0];
}

export async function addReaction(r: {
  projectId: string;
  type: string;
  t: number;
  note: string | null;
  viewerId: string;
}): Promise<number> {
  const rows = await q<{ id: number }>(
    `INSERT INTO reactions (project_id, type, t, note, viewer_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [r.projectId, r.type, r.t, r.note, r.viewerId]
  );
  return rows[0].id;
}

/** Basic spam guard: per viewer, per project. */
export async function viewerRate(projectId: string, viewerId: string) {
  const rows = await q<{ total: number; lastMinute: number }>(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE created_at > now() - interval '1 minute')::int AS "lastMinute"
     FROM reactions WHERE project_id = $1 AND viewer_id = $2`,
    [projectId, viewerId]
  );
  return rows[0];
}

/** Only the viewer who created a reaction can attach a note to it. */
export async function setReactionNote(id: number, viewerId: string, note: string | null): Promise<boolean> {
  const rows = await q(`UPDATE reactions SET note = $1 WHERE id = $2 AND viewer_id = $3 RETURNING id`, [
    note,
    id,
    viewerId,
  ]);
  return rows.length > 0;
}

export async function setPanelSettings(
  projectId: string,
  settings: { followupUrl: string | null; completionCode: string | null }
) {
  await q(`UPDATE projects SET followup_url = $2, completion_code = $3 WHERE id = $1`, [
    projectId,
    settings.followupUrl,
    settings.completionCode,
  ]);
}

export interface ViewerIdentity {
  participantId?: string | null;
  studyId?: string | null;
  sessionId?: string | null;
}

/** Make sure a viewer row exists (called on every tap), and record their panel ids if we have them. */
export async function touchViewer(projectId: string, viewerId: string, ids: ViewerIdentity) {
  await q(
    `INSERT INTO viewers (project_id, viewer_id, participant_id, study_id, session_id)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (project_id, viewer_id) DO UPDATE SET
       participant_id = COALESCE(EXCLUDED.participant_id, viewers.participant_id),
       study_id       = COALESCE(EXCLUDED.study_id, viewers.study_id),
       session_id     = COALESCE(EXCLUDED.session_id, viewers.session_id),
       last_seen_at   = now()`,
    [projectId, viewerId, ids.participantId ?? null, ids.studyId ?? null, ids.sessionId ?? null]
  );
}

/**
 * Watch-progress heartbeat. Counters are cumulative on the client, so we keep the
 * maximum ever reported (a reload or an out-of-order beacon can't lower them).
 * Returns whether the viewer has completed the video.
 */
export async function recordProgress(
  projectId: string,
  viewerId: string,
  ids: ViewerIdentity,
  p: { duration: number; watchedSeconds: number; furthest: number; pauses: number; skips: number; completed: boolean }
): Promise<boolean> {
  const rows = await q<{ completed: boolean }>(
    `INSERT INTO viewers (project_id, viewer_id, participant_id, study_id, session_id,
                          duration, watched_seconds, furthest_t, pauses, skips, completed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CASE WHEN $11::boolean THEN now() END)
     ON CONFLICT (project_id, viewer_id) DO UPDATE SET
       participant_id  = COALESCE(EXCLUDED.participant_id, viewers.participant_id),
       study_id        = COALESCE(EXCLUDED.study_id, viewers.study_id),
       session_id      = COALESCE(EXCLUDED.session_id, viewers.session_id),
       duration        = GREATEST(viewers.duration, EXCLUDED.duration),
       watched_seconds = GREATEST(viewers.watched_seconds, EXCLUDED.watched_seconds),
       furthest_t      = GREATEST(viewers.furthest_t, EXCLUDED.furthest_t),
       pauses          = GREATEST(viewers.pauses, EXCLUDED.pauses),
       skips           = GREATEST(viewers.skips, EXCLUDED.skips),
       completed_at    = COALESCE(viewers.completed_at, EXCLUDED.completed_at),
       last_seen_at    = now()
     RETURNING completed_at IS NOT NULL AS completed`,
    [
      projectId,
      viewerId,
      ids.participantId ?? null,
      ids.studyId ?? null,
      ids.sessionId ?? null,
      p.duration,
      p.watchedSeconds,
      p.furthest,
      p.pauses,
      p.skips,
      p.completed,
    ]
  );
  return rows[0].completed;
}

type RawViewer = Omit<ViewerSummary, "viewer" | "maxTapsIn3s"> & { viewerId: string };
type RawReaction = Omit<Reaction, "viewer"> & { viewerId: string };

/**
 * Everything the results page needs. Raw viewer ids never leave the server (they'd let
 * the results-link holder edit viewers' notes); each viewer becomes a stable small number,
 * assigned in order of first appearance, which is all unique-viewer counting needs.
 * Excluded viewers are included and flagged; the client leaves them out of the heatmap.
 */
export async function getResults(projectId: string): Promise<{ reactions: Reaction[]; viewers: ViewerSummary[] }> {
  // Reactions first: any viewer in this snapshot of reactions is then guaranteed to be in the viewer list.
  const rawReactions = await q<RawReaction>(
    `SELECT id, type, t, note, viewer_id AS "viewerId"
     FROM reactions WHERE project_id = $1 ORDER BY t ASC, id ASC`,
    [projectId]
  );
  const rawViewers = await q<RawViewer>(
      `WITH ids AS (
         SELECT viewer_id FROM viewers WHERE project_id = $1
         UNION
         SELECT viewer_id FROM reactions WHERE project_id = $1
       ), taps AS (
         SELECT viewer_id,
                COUNT(*)::int AS taps,
                COUNT(*) FILTER (WHERE type = 'hooked')::int AS hooked,
                COUNT(*) FILTER (WHERE type = 'slow')::int AS slow,
                COUNT(*) FILTER (WHERE type = 'confused')::int AS confused,
                COUNT(*) FILTER (WHERE type = 'note')::int AS note,
                MIN(created_at) AS first_tap,
                MAX(created_at) AS last_tap
         FROM reactions WHERE project_id = $1 GROUP BY viewer_id
       )
       SELECT ids.viewer_id AS "viewerId",
              v.participant_id AS "participantId", v.study_id AS "studyId", v.session_id AS "sessionId",
              LEAST(v.first_seen_at, t.first_tap) AS "firstSeen",
              GREATEST(v.last_seen_at, t.last_tap) AS "lastSeen",
              v.duration,
              COALESCE(v.watched_seconds, 0) AS "watchedSeconds",
              COALESCE(v.furthest_t, 0) AS furthest,
              COALESCE(v.pauses, 0) AS pauses,
              COALESCE(v.skips, 0) AS skips,
              (v.completed_at IS NOT NULL) AS completed,
              COALESCE(v.excluded, false) AS excluded,
              COALESCE(t.taps, 0) AS taps, COALESCE(t.hooked, 0) AS hooked, COALESCE(t.slow, 0) AS slow,
              COALESCE(t.confused, 0) AS confused, COALESCE(t.note, 0) AS note
       FROM ids
       LEFT JOIN viewers v ON v.project_id = $1 AND v.viewer_id = ids.viewer_id
       LEFT JOIN taps t ON t.viewer_id = ids.viewer_id
       ORDER BY "firstSeen" ASC, ids.viewer_id ASC`,
    [projectId]
  );

  const number = new Map(rawViewers.map((v, i) => [v.viewerId, i + 1]));
  const reactions: Reaction[] = rawReactions.flatMap(({ viewerId, ...r }) => {
    const viewer = number.get(viewerId);
    return viewer ? [{ ...r, viewer }] : [];
  });

  // Burst check: most taps by one viewer inside any 3-second stretch of video.
  const times = new Map<number, number[]>();
  for (const r of reactions) (times.get(r.viewer) ?? times.set(r.viewer, []).get(r.viewer)!).push(r.t);
  const maxIn3s = (ts: number[] = []) => {
    let best = 0;
    for (let i = 0, j = 0; i < ts.length; i++) {
      while (ts[i] - ts[j] >= 3) j++;
      best = Math.max(best, i - j + 1);
    }
    return best;
  };

  const viewers: ViewerSummary[] = rawViewers.map((raw, i) => {
    const v: Partial<RawViewer> = { ...raw };
    delete v.viewerId; // never send raw ids to the client
    return {
      ...(v as Omit<RawViewer, "viewerId">),
      viewer: i + 1,
      firstSeen: new Date(raw.firstSeen).toISOString(),
      lastSeen: new Date(raw.lastSeen).toISOString(),
      maxTapsIn3s: maxIn3s(times.get(i + 1)),
    };
  });
  return { reactions, viewers };
}

/** Exclude or re-include a viewer, addressed by their results-page number. */
export async function setViewerExcluded(projectId: string, viewerNumber: number, excluded: boolean): Promise<boolean> {
  const rows = await q<{ viewerId: string }>(
    `WITH ids AS (
       SELECT viewer_id, first_seen_at AS seen FROM viewers WHERE project_id = $1
       UNION ALL
       SELECT viewer_id, created_at FROM reactions WHERE project_id = $1
     )
     SELECT viewer_id AS "viewerId" FROM ids GROUP BY viewer_id
     ORDER BY MIN(seen) ASC, viewer_id ASC OFFSET $2 LIMIT 1`,
    [projectId, viewerNumber - 1]
  );
  if (!rows[0]) return false;
  await q(
    `INSERT INTO viewers (project_id, viewer_id, excluded) VALUES ($1, $2, $3)
     ON CONFLICT (project_id, viewer_id) DO UPDATE SET excluded = EXCLUDED.excluded`,
    [projectId, rows[0].viewerId, excluded]
  );
  return true;
}
