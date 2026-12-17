# HookCheck

Real-time audience feedback on video rough cuts. Paste an unlisted YouTube or Vimeo link, send viewers a link, and see where they were hooked, bored, or confused.

## Storage

Projects and reactions live in **Postgres**, reached through the `DATABASE_URL` environment variable.
On Neon (and Vercel) the app uses `@neondatabase/serverless`'s HTTP driver: one HTTPS round trip per query, no connection pool to exhaust across serverless invocations. If `DATABASE_URL` points at `localhost`, it uses a normal `pg` pool instead, so you can develop against a local Postgres. All SQL is in `src/lib/db.ts`; the schema lives in `src/lib/schema.mjs`. Tables are created or upgraded automatically on first request after a deploy (and by `npm run db:migrate`). Every statement is idempotent (`IF NOT EXISTS`), so running it again is harmless.

## Set up Neon + Vercel

1. **Create the database.** At neon.tech, create a project (pick the region closest to your Vercel functions, e.g. `us-east-1` for Vercel's default `iad1`). Click **Connect**, turn on **Connection pooling**, and copy the connection string (the host contains `-pooler`).
2. **Local env.** `cp .env.example .env.local` and paste the string as `DATABASE_URL`. Never commit `.env.local`.
3. **Create the tables.** `npm install && npm run db:migrate` (optional: the app also does this on first request).
4. **Run locally.** `npm run dev` and open http://localhost:3000.
5. **Vercel.** Import the repo, then **Settings → Environment Variables**, add `DATABASE_URL` for Production and Preview, and deploy. (Alternatively, add Neon from Vercel's **Storage / Marketplace** tab, which sets `DATABASE_URL` for you.)
6. **Optional but recommended:** in Neon, create a separate branch for Preview deployments so test reactions don't mix with real ones.

Requires Node.js 20.9+ (tested on Node 22).

## Pages

| Route | What it does |
| --- | --- |
| `/` | Create a project (title + YouTube/Vimeo URL). Returns a viewer link and a results link. |
| `/watch/[id]` | Viewer page. 🔥 😴 🤔 💡 buttons (or keys 1–4) stamp the current playback second without pausing. An optional 1-line note can be attached to the last reaction. |
| `/results/[resultsId]` | Player, stacked reaction timeline in 3-second buckets (green/red/yellow), biggest spikes, and a clickable notes list that seeks the video. Polls for new reactions every 5s. |

## Paid viewer panels (Prolific)

1. On the results page, open **Paid viewer panel** and copy the study URL into Prolific. It carries `PROLIFIC_PID`, `STUDY_ID` and `SESSION_ID` (`?pid=` also works for other panels), which are stored with the viewer's taps and progress.
2. Optionally set a **follow-up form link** (the viewer's ids are appended, or put `{PID}` where you want it) or a **completion code**. Either is shown only after the viewer has actually played at least 90% of the video, and the code isn't in the page source before that. Panel viewers who skip ahead are told how much they missed and can jump to the first gap.
3. Every viewer who presses play is recorded, including people who never tap: seconds watched, furthest point, pauses, skips ahead, and whether they finished. The viewer count and "x of N" figures use this.
4. The **Viewers** table lets you exclude viewers from the timeline (their data is kept) and **Download CSV** gives one row per viewer, with a burst column (most taps within 3 seconds of video).

The completion check runs in the browser and the server re-checks the numbers, but a determined viewer could still fake them. Treat it as a filter for honest-but-lazy viewers, not as security.

**How the heatmap counts:** each browser gets a persistent anonymous `viewerId` in `localStorage`. Bars show the number of *unique viewers* who pressed each reaction in each 3-second window, so one viewer tapping 🔥 ten times counts once. Excluded viewers are left out. Raw viewer ids never leave the server; the results API sends a per-project viewer number instead.

**Deliberate deviation from the spec:** the results URL uses a separate 24-char secret id, not the viewer id. With a shared id, any viewer could swap `/watch/` for `/results/` and read everyone's notes.

## Known limitations

- **No accounts.** Anyone with the results link can see results; anyone with the viewer link can react. Projects can't be edited or deleted from the UI.
- **Spam guard is light:** per-viewer cap of 40 reactions/minute and 500 per project. The `viewerId` is client-generated, so clearing storage, using incognito, or scripting the API mints new "viewers". Add auth or a captcha before posting viewer links publicly.
- **Unique-viewer counts are per browser, not per person.** The same person on phone and laptop counts twice.
- **Embeds:** unlisted YouTube/Vimeo videos work; private videos, videos with embedding disabled, and Vimeo videos with domain-restricted embeds won't play. For unlisted Vimeo, paste the full link including the hash (`vimeo.com/123456/abcdef…`).
- **Keyboard shortcuts** only fire when the page has focus. After clicking inside the video, the iframe owns the keyboard until the viewer clicks the page.
