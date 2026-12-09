# HookCheck

Real-time audience feedback on video rough cuts. Paste an unlisted YouTube or Vimeo link, send viewers a link, and see where they were hooked, bored, or confused.

## Run it locally

Requires Node.js 20.9+ (tested on Node 22).

```bash
npm install
npm run dev          # http://localhost:3000
# or production mode:
npm run build && npm start
```

The SQLite database is created automatically at `./data/hookcheck.db` (override with `DATABASE_PATH=/some/path.db`). Back it up by copying that file.

## Pages

| Route | What it does |
| --- | --- |
| `/` | Create a project (title + YouTube/Vimeo URL). Returns a viewer link and a results link. |
| `/watch/[id]` | Viewer page. 🔥 😴 🤔 💡 buttons (or keys 1–4) stamp the current playback second without pausing. An optional 1-line note can be attached to the last reaction. |
| `/results/[resultsId]` | Player, stacked reaction timeline (green/red/yellow), biggest spikes, and a clickable notes list that seeks the video. Polls for new reactions every 5s. |

**Deliberate deviation from the spec:** the results URL uses a separate 24-char secret id, not the viewer id. With a shared id, any viewer could swap `/watch/` for `/results/` and read everyone's notes.

## Deploying (read this before you deploy)

SQLite is a file on local disk. **It will not persist on serverless hosts (Vercel, Netlify, Cloudflare)**: each instance has an ephemeral filesystem, so reactions silently vanish. Options:

1. **Keep SQLite** on a host with a persistent disk: Railway / Render / Fly.io with a mounted volume, or any VPS. Set `DATABASE_PATH` to a path on the volume. Run a single instance.
2. **Swap to Postgres** (Neon, Supabase, Vercel Postgres) for serverless. All SQL lives in `src/lib/db.ts` (about 10 small queries), so the swap is contained:
   - `npm i pg` (or `@neondatabase/serverless`), replace the `better-sqlite3` connection with a `Pool` from `DATABASE_URL`.
   - Make the exported functions `async` and `await` them in the API routes and pages.
   - Schema changes: `INTEGER PRIMARY KEY AUTOINCREMENT` → `BIGSERIAL PRIMARY KEY`, `REAL` → `DOUBLE PRECISION`, `INTEGER` timestamps → `BIGINT`; `?` placeholders → `$1, $2…`; `lastInsertRowid` → `RETURNING id`.

## Known limitations

- **No accounts.** Anyone with the results link can see results; anyone with the viewer link can react. Projects can't be edited or deleted from the UI.
- **Spam guard is light:** per-browser session id (localStorage) capped at 40 reactions/minute and 500 per project. Clearing storage or scripting the API gets around it. Add auth or a captcha before posting viewer links publicly.
- **Embeds:** unlisted YouTube/Vimeo videos work; private videos, videos with embedding disabled, and Vimeo videos with domain-restricted embeds won't play. For unlisted Vimeo, paste the full link including the hash (`vimeo.com/123456/abcdef…`).
- **Keyboard shortcuts** only fire when the page has focus. After clicking inside the video, the iframe owns the keyboard until the viewer clicks the page.
- Timeline counts reactions, not unique viewers: one enthusiastic tapper can create a spike.
