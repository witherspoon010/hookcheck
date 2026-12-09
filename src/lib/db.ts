import "server-only";
import { neon } from "@neondatabase/serverless";
import { customAlphabet } from "nanoid";
import type { Provider } from "./video";
import type { Reaction } from "./reactions";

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
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS projects (
     id          TEXT PRIMARY KEY,
     results_id  TEXT NOT NULL UNIQUE,
     title       TEXT NOT NULL,
     url         TEXT NOT NULL,
     provider    TEXT NOT NULL,
     video_id    TEXT NOT NULL,
     video_hash  TEXT,
     created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS reactions (
     id          SERIAL PRIMARY KEY,
     project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
     type        TEXT NOT NULL,
     t           DOUBLE PRECISION NOT NULL,
     note        TEXT,
     viewer_id   TEXT NOT NULL,
     created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS reactions_project_t ON reactions(project_id, t)`,
  `CREATE INDEX IF NOT EXISTS reactions_viewer ON reactions(project_id, viewer_id, created_at)`,
];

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
}

const projectCols = `id, results_id AS "resultsId", title, url, provider,
  video_id AS "videoId", video_hash AS "videoHash"`;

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

/**
 * Reactions for the results page. Raw viewer ids are never sent to the client
 * (they'd let the results-link holder edit viewers' notes); each viewer becomes
 * a small integer instead, which is all the unique-viewer counting needs.
 */
export async function listReactions(projectId: string): Promise<Reaction[]> {
  return q<Reaction>(
    `SELECT id, type, t, note,
            (DENSE_RANK() OVER (ORDER BY viewer_id))::int AS viewer
     FROM reactions WHERE project_id = $1 ORDER BY t ASC, id ASC`,
    [projectId]
  );
}

export async function countViewers(projectId: string): Promise<number> {
  const rows = await q<{ n: number }>(
    `SELECT COUNT(DISTINCT viewer_id)::int AS n FROM reactions WHERE project_id = $1`,
    [projectId]
  );
  return rows[0].n;
}
