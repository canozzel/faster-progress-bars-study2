# 09 — Remote participation: architecture, data storage, security and Netlify deployment

> **Status 23 Nov 2026: no longer in use.** The supervisor did not allow online participation. The Netlify site
> `qmul-progress-bars-study2` was deleted and its Blobs store emptied (only demo test data were stored). The study now runs
> in person on the researchers' laptop — see `10-in-person-sessions.md`. This document is kept for the record.


Version 2 of the instrument lets about 20 participants complete Study 2 on their own laptop/desktop
from a link, without a researcher present. The experiment itself (seven conditions, 5000 ms bars,
constant fill, independent ribbing, 49 ordered pairs incl. self-comparisons, per-participant seeded
order, sequential presentation, first/second/equal, replay, timing records) is unchanged; see
`02-implementation-specification.md`.

The paper does not report whether its participants used one shared computer or a lab setting, so
remote participation is **not** presented as a deviation from a verified original procedure. It is
simply *our* administration setting, and its consequences (device heterogeneity, unsupervised
environment) are documented in `08-deviations-and-open-decisions.md` §D.

## 1. Architecture (chosen and why)

```
Participant browser (Netlify CDN, HTTPS)                     Netlify Function  /api/*          Netlify Blobs
 ├─ stimulus engine (local rAF + performance.now)  ──────►   server/api.ts   ──────────────►   store "study2-data"
 ├─ IndexedDB: local copy + OUTBOX (recovery only)  POST     validate · merge · authorise       sessions/<session_id>  (1 JSON doc / session)
 └─ SyncManager (uploads between presentations)     /sync                                       settings/collection
Researcher browser  ─── login (cookie) ──►  /api/researcher/*  (list, detail, export, links)   trash/<session_id>
```

**Decision: Netlify Functions + Netlify Blobs.** Reasons: (1) it runs inside the same Netlify site
that serves the app, so no second provider, account or database server is needed; (2) Blobs is
Netlify's persistent object store (unlike the function's temporary file system, which is never used
here); (3) conditional writes (`onlyIfNew`, `onlyIfMatch` ETags) give race-safe creation and updates;
(4) the API code is plain TypeScript and is tested locally against `@netlify/blobs`' own local server.
A SQL database (e.g. Supabase/Postgres) was not needed for ~20 sessions × ~150 records.

### How a response travels

1. The animation runs entirely in the participant's browser from `performance.now()` /
   `requestAnimationFrame`; it never waits for the network.
2. When a response is clicked, the trial record is written to IndexedDB **and**, in the same
   transaction, into the local outbox (`src/data/store.ts`). The same happens for attempts (incl.
   interrupted ones), events and session snapshots.
3. The `SyncManager` (`src/sync/sync-manager.ts`) uploads the outbox in batches **only while no
   stimulus is on screen** (it is paused when a presentation starts; a request is never started
   during a presentation — verified by test). Failures are retried with back-off (2 s → 60 s) and on
   the browser's `online` event.
4. The server (`server/api.ts`, `server/validate.ts`) checks the session token, validates every
   record against the session's own server-side schedule, merges it idempotently, and answers per
   record: `stored`, `duplicate`, `conflict` (a different final value was re-sent; the original is
   kept, the copy is logged) or `rejected` (invalid).
5. Only acknowledged revisions are removed from the outbox. A newer local copy queued meanwhile is
   kept and sent later.
6. The completion screen says "Your responses have been saved" **only** after the outbox is empty and
   `/api/session/status` confirms that the server holds every answered trial. Otherwise it shows a
   pending message, keeps retrying, and offers a "Try again" button.

### Idempotency and duplicates

Records are stored in a per-session document keyed by stable IDs (`trial_id`, `attempt_id`,
`event_uid`), so re-sending can never create a second row. A trial that already has a response is
never overwritten. Session creation uses `onlyIfNew`; session updates use `onlyIfMatch` with the
ETag (with up to 4 retries) so two tabs cannot silently overwrite each other.

### Resume

The session ID and its token are kept in the participant's IndexedDB. Reopening the link in the same
browser shows "Welcome back"; the stored schedule is reused (never regenerated), any presentation
that was running is recorded as `interrupted (page_unload_or_reload)`, and that pair is shown again
from the start. Unsent records from earlier visits are uploaded in the background. A different
browser/device cannot resume (it would start a new session).

### Session states shown to researchers

| sync_state | meaning |
|---|---|
| `complete` | status `completed` **and** the server holds all 49 main responses **and** the browser reported nothing left to upload |
| `pending_sync` | the participant finished (or stopped) but the server is still missing data the browser reported as pending |
| `in_progress` | running, last upload < 30 min ago |
| `incomplete` | stopped, ineligible, terminated, or in progress with no upload for > 30 min |

## 2. What is stored, where

* **Central record (authoritative):** Netlify Blobs store `study2-data` of your Netlify site, key
  `sessions/<session_id>`: the session record (pseudonymous participant ID, mode, seed, full
  schedule, technical display data, calibration with method/repeats/uncertainty, self-report
  declarations, device check), all trial records, all presentation attempts with per-bar timing, all
  events, upload conflicts, researcher actions, and the SHA-256 hash of the session token (never the
  token; never exported). Plus `settings/collection` (which links are open, who opened them, and
  the affirmations) and small `ratelimit/...` counters keyed by a salted hash of the IP (no raw IPs).
* **Participant browser:** IndexedDB database `harrison2010-study2` — a recovery copy and outbox for
  that participant's own session only.
* **Not collected:** names, e-mail addresses, signatures, raw IP addresses, free text.
* **Storage region:** the store is pinned to **`eu-central-1` (Frankfurt, Germany)** in
  `netlify/functions/api.mts` (`BLOBS_REGION`; requires `@netlify/blobs` ≥ 11). Netlify's docs: without
  this, site-wide stores default to `us-east-2` (Ohio, USA); the region must be passed on every
  `getStore` call; changing it later does **not** move existing data. Verified on 2026-11-17: a new
  production session was written to the EU store, not the US store. (Before that date the app used the
  US default; that store contained only three test sessions and rate-limit counters, all permanently
  deleted on 2026-11-17 — the US store is now empty.)
* **Provider:** Netlify, Inc. (US company). Netlify lists AWS (location: US) as its hosting/storage
  sub-processor and states that blobs are encrypted at rest and in transit. Netlify is listed as a
  certified participant in the EU-US and Swiss-US Data Privacy Framework; the **UK Extension is not
  mentioned** on its Trust Center page — ask the university's data-protection office whether this
  matters for your study. Netlify does not publish how long its own request logs (which contain IP
  addresses) are kept ("Data Retention and Deletion Summary — access on request").
* **No automatic deletion:** data stay until you delete them (see "Permanent deletion" below).

## 3. Security model

| Concern | Measure |
|---|---|
| Public link → other participants' data | Participant endpoints accept a random 256-bit bearer token issued at session start and only act on that one session; there is no participant read endpoint except counts for one's own session. |
| Writing into another session / forged trials | Token per session; every record is checked against that session's server-side schedule (trial IDs, conditions, order, block), response values, consistency (chosen condition, status), sizes and limits. |
| Researcher access | `/api/researcher/*` requires a login. One shared researcher password is kept in the Netlify environment variable `RESEARCHER_PASSWORD` (never in the code, the site files or the browser) and checked on the server in constant time; success sets an **HMAC-SHA256-signed, HttpOnly, Secure, SameSite=Strict** cookie (8 h, path `/api/researcher`). The name typed at login only labels actions in the activity log. Changing the password logs everyone out. No PIN or secret URL is used as protection. Without the variable (or with fewer than 12 characters) the endpoints fail closed (503). |
| CSRF | SameSite=Strict cookie, `Origin` check on every POST, and a custom header (`x-study2-csrf`) required on researcher POSTs. |
| Brute force / abuse | Login: 10 attempts / 15 min per network; session creation: 30 / hour per network; uploads: 600 requests / 10 min per network; body ≤ 600 kB, ≤ 200 records per request, per-session caps on events/attempts. (Best-effort counters; not a full WAF.) |
| Secrets | Only in Netlify environment variables (`RESEARCHER_PASSWORD`; optional `SESSION_SECRET`). `.env*` files are git-ignored; `.env.example` contains no values. `npm run check:secrets` verifies that the client bundle contains no server code or secret names. |
| Main data collection by accident | Main link closed by default and refuses to open while the materials are DRAFT or contain placeholders; opening pilot/main requires two recorded affirmations. |
| Accidental deletion | No delete endpoint. "Move to trash" (typed session-ID confirmation) moves the document to `trash/`, from where it can be restored. Permanent deletion is a deliberate manual step (below). |
| Headers | CSP (`default-src 'self'`), `frame-ancestors 'none'`, HSTS, nosniff, no-referrer (see `netlify.toml`). |

Limitations: this is a small-study tool, not an enterprise system. Both researchers share one
password; there is no 2-factor authentication. Choose a long password used nowhere else, and share
it only between the two of you.

## 4. Deploying on Netlify

Prerequisites: a Netlify account (the free plan is sufficient for this scale — check current
limits yourself), Node ≥ 20 locally.

1. **Create the site and deploy.** Either connect the Git repository in the Netlify UI (build command
   `npm run build`, publish directory `dist` — both come from `netlify.toml`), or use the CLI:

   ```bash
   npx netlify-cli@27.16.1 deploy --build --prod --site-name <site-name>
   ```

2. **Set the researcher password**: Netlify → your site → *Site configuration* → *Environment
   variables* → *Add a variable*: key `RESEARCHER_PASSWORD`, value = a password of at least 12
   characters (scopes: all, or at least *Functions*). Save.
3. **Redeploy** so the function picks it up: *Deploys* → *Trigger deploy* → *Deploy site*.
   (Netlify CLI alternative: `netlify env:set RESEARCHER_PASSWORD` then `netlify deploy --build --prod`.)
4. Open `https://<site>.netlify.app/researcher`, log in, check **Study links**: demo is open, pilot
   and main are closed. Run a demo session yourself from `https://<site>.netlify.app/?mode=demo&new=1`.
5. Finalise the materials (`src/config/materials.json`, status `FINAL`), redeploy, then open the pilot
   link, and later the main link, from the dashboard.

Participant links: main `https://<site>/`, pilot `https://<site>/?mode=pilot`, demo
`https://<site>/?mode=demo`. Optionally append `&pid=P01` (or `?pid=P01`) to assign your own
pseudonymous code.

### Local development

```bash
cp .env.example .env.local   # then set RESEARCHER_PASSWORD to a local test password
npm run dev                  # http://localhost:5173 (participant) and /researcher
```

The Vite dev/preview server mounts the same `/api` code and stores data with `@netlify/blobs`' local
emulation in `.local-data/blobs` (git-ignored). `netlify dev` (Netlify CLI) also works.

### Permanent deletion (e.g. a withdrawal request)

1. In the dashboard, move the session to Trash (typed confirmation).
2. Delete the blob permanently, e.g. with the Netlify CLI from the linked project folder (note the
   region flag — without it the CLI looks in the US default region):
   `npx netlify-cli@27.16.1 blobs:delete study2-data trash/<session_id> --region eu-central-1` — and
   delete it from any exported files you hold, following your protocol.

At the end of the project, list and delete everything in the same way
(`blobs:list study2-data --region eu-central-1`). Rate-limit counters (`ratelimit/...`, salted IP
hashes) are not deleted automatically either.
