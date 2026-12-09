import "server-only";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { customAlphabet } from "nanoid";
import type { Provider } from "./video";
import type { Reaction } from "./reactions";

// SQLite file on local disk. NOTE: this does not persist on serverless hosts
// (Vercel, Netlify): see README "Deploying" for the Postgres swap.
const DB_PATH = process.env.DATABASE_PATH ?? path.join(process.cwd(), "data", "hookcheck.db");

const g = globalThis as unknown as { __hookcheckDb?: Database.Database };

function open(): Database.Database {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id          TEXT PRIMARY KEY,          -- public viewer id (/watch/:id)
      results_id  TEXT NOT NULL UNIQUE,      -- secret results id (/results/:results_id)
      title       TEXT NOT NULL,
      url         TEXT NOT NULL,
      provider    TEXT NOT NULL,
      video_id    TEXT NOT NULL,
      video_hash  TEXT,
      created_at  INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reactions (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      type        TEXT NOT NULL,
      t           REAL NOT NULL,
      note        TEXT,
      session_id  TEXT NOT NULL,
      created_at  INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS reactions_project_t ON reactions(project_id, t);
    CREATE INDEX IF NOT EXISTS reactions_session ON reactions(project_id, session_id, created_at);
  `);
  return db;
}

export const db = (g.__hookcheckDb ??= open());

const viewerId = customAlphabet("23456789abcdefghjkmnpqrstuvwxyz", 10);
const secretId = customAlphabet("23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ", 24);

export interface Project {
  id: string;
  resultsId: string;
  title: string;
  url: string;
  provider: Provider;
  videoId: string;
  videoHash: string | null;
  createdAt: number;
}

const projectCols = `id, results_id AS resultsId, title, url, provider, video_id AS videoId,
  video_hash AS videoHash, created_at AS createdAt`;

export function createProject(input: {
  title: string;
  url: string;
  provider: Provider;
  videoId: string;
  videoHash?: string;
}): Project {
  const p: Project = {
    id: viewerId(),
    resultsId: secretId(),
    title: input.title,
    url: input.url,
    provider: input.provider,
    videoId: input.videoId,
    videoHash: input.videoHash ?? null,
    createdAt: Date.now(),
  };
  db.prepare(
    `INSERT INTO projects (id, results_id, title, url, provider, video_id, video_hash, created_at)
     VALUES (@id, @resultsId, @title, @url, @provider, @videoId, @videoHash, @createdAt)`
  ).run(p);
  return p;
}

export function getProject(id: string): Project | undefined {
  return db.prepare(`SELECT ${projectCols} FROM projects WHERE id = ?`).get(id) as Project | undefined;
}

export function getProjectByResultsId(resultsId: string): Project | undefined {
  return db.prepare(`SELECT ${projectCols} FROM projects WHERE results_id = ?`).get(resultsId) as
    | Project
    | undefined;
}

export function addReaction(r: {
  projectId: string;
  type: string;
  t: number;
  note: string | null;
  sessionId: string;
}): number {
  const info = db
    .prepare(
      `INSERT INTO reactions (project_id, type, t, note, session_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(r.projectId, r.type, r.t, r.note, r.sessionId, Date.now());
  return Number(info.lastInsertRowid);
}

/** Basic spam guard: per viewer session, per project. */
export function sessionRate(projectId: string, sessionId: string) {
  const now = Date.now();
  const row = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN created_at > ? THEN 1 ELSE 0 END) AS lastMinute
       FROM reactions WHERE project_id = ? AND session_id = ?`
    )
    .get(now - 60_000, projectId, sessionId) as { total: number; lastMinute: number | null };
  return { total: row.total, lastMinute: row.lastMinute ?? 0 };
}

/** Only the session that created a reaction can attach a note to it. */
export function setReactionNote(id: number, sessionId: string, note: string | null): boolean {
  const info = db
    .prepare(`UPDATE reactions SET note = ? WHERE id = ? AND session_id = ?`)
    .run(note, id, sessionId);
  return info.changes > 0;
}

export function listReactions(projectId: string): Reaction[] {
  return db
    .prepare(
      `SELECT id, type, t, note, created_at AS createdAt
       FROM reactions WHERE project_id = ? ORDER BY t ASC, id ASC`
    )
    .all(projectId) as Reaction[];
}

export function countViewers(projectId: string): number {
  const row = db
    .prepare(`SELECT COUNT(DISTINCT session_id) AS n FROM reactions WHERE project_id = ?`)
    .get(projectId) as { n: number };
  return row.n;
}
