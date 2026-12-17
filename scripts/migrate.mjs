// Creates or upgrades the tables in the database at DATABASE_URL. Safe to run repeatedly.
// Usage: npm run db:migrate   (reads .env.local / .env)
import { neon } from "@neondatabase/serverless";
import pg from "pg";
import { SCHEMA } from "../src/lib/schema.mjs";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}
const local = ["localhost", "127.0.0.1"].includes(new URL(url).hostname);
const run = local
  ? (() => { const pool = new pg.Pool({ connectionString: url }); return { q: (s) => pool.query(s), end: () => pool.end() }; })()
  : (() => { const sql = neon(url); return { q: (s) => sql.query(s), end: async () => {} }; })();

for (const s of SCHEMA) await run.q(s);
await run.end();
console.log("Schema ready.");
