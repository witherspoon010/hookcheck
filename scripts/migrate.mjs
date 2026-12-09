// Creates the tables in the database at DATABASE_URL. Safe to run repeatedly.
// Usage: npm run db:migrate   (reads .env.local / .env)
import { neon } from "@neondatabase/serverless";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}
const local = ["localhost", "127.0.0.1"].includes(new URL(url).hostname);
const run = local
  ? (() => { const pool = new pg.Pool({ connectionString: url }); return { q: (s) => pool.query(s), end: () => pool.end() }; })()
  : (() => { const sql = neon(url); return { q: (s) => sql.query(s), end: async () => {} }; })();

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS projects (
     id TEXT PRIMARY KEY, results_id TEXT NOT NULL UNIQUE, title TEXT NOT NULL, url TEXT NOT NULL,
     provider TEXT NOT NULL, video_id TEXT NOT NULL, video_hash TEXT,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS reactions (
     id SERIAL PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
     type TEXT NOT NULL, t DOUBLE PRECISION NOT NULL, note TEXT, viewer_id TEXT NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS reactions_project_t ON reactions(project_id, t)`,
  `CREATE INDEX IF NOT EXISTS reactions_viewer ON reactions(project_id, viewer_id, created_at)`,
];
for (const s of SCHEMA) await run.q(s);
await run.end();
console.log("Schema ready.");
