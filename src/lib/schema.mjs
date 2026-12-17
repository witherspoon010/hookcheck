// Single source of truth for the database schema. Every statement is idempotent,
// so it is safe to run on every cold start (src/lib/db.ts does) and by hand
// (`npm run db:migrate`, scripts/migrate.mjs).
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

  // v3 (paid panels): end-of-video destination per project.
  `ALTER TABLE projects ADD COLUMN IF NOT EXISTS followup_url TEXT`,
  `ALTER TABLE projects ADD COLUMN IF NOT EXISTS completion_code TEXT`,

  // v3: one row per viewer per project, including viewers who never tap.
  // Legacy viewers (taps from before v3) have no row; queries union them in from reactions.
  `CREATE TABLE IF NOT EXISTS viewers (
     project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
     viewer_id       TEXT NOT NULL,
     participant_id  TEXT,
     study_id        TEXT,
     session_id      TEXT,
     first_seen_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
     last_seen_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
     duration        DOUBLE PRECISION,
     watched_seconds INT NOT NULL DEFAULT 0,
     furthest_t      DOUBLE PRECISION NOT NULL DEFAULT 0,
     pauses          INT NOT NULL DEFAULT 0,
     skips           INT NOT NULL DEFAULT 0,
     completed_at    TIMESTAMPTZ,
     excluded        BOOLEAN NOT NULL DEFAULT false,
     PRIMARY KEY (project_id, viewer_id)
   )`,
];
