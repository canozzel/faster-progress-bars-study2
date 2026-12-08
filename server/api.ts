// HTTP API (Web Request -> Response). Runs as one Netlify Function (netlify/functions/api.mts) and,
// for local development/tests, inside the Vite dev server (server/dev-plugin.ts).
//
// Participant endpoints (authorised by a per-session bearer token, can only touch their own session):
//   POST /api/session/start      create a session: server picks session ID, seed and schedule
//   POST /api/session/sync       idempotent batch upload of trial/attempt/event/session records
//   GET  /api/session/status     server-side counts for the caller's own session
//   GET  /api/study/status       is the link for a mode currently open? (no data)
// Researcher endpoints (shared RESEARCHER_PASSWORD -> signed HttpOnly cookie; the name entered at
// login only labels actions in the activity log):
//   POST /api/researcher/login | logout      GET /api/researcher/me
//   GET  /api/researcher/sessions            GET /api/researcher/session?id=
//   GET  /api/researcher/export?scope=mode&mode=main|pilot|demo&format=zip|json  (or scope=session&id=)
//   GET/POST /api/researcher/settings        open/close pilot and main collection
//   POST /api/researcher/session/terminate | trash | restore   (typed confirmation required)
//   GET  /api/researcher/trash

import pkg from '../package.json';
import { configHash, materials, materialsProblems, studyConfig } from '../src/config';
import { buildExportFiles, exportZip, type ExportScope } from '../src/data/export';
import { buildSession, PARTICIPANT_ID_PATTERN } from '../src/engine/session-factory';
import type { Mode } from '../src/types';
import { checkPassword, clearCookie, COOKIE_MAX_AGE_S, newSecretToken, randomCode, randomUint32, readCookie, researcherConfigProblem, sessionCookie, sha256Hex, signingKey, signToken, tokenMatches, verifyToken } from './auth';
import { BUNDLE_FORMAT, sessionKey, summarize, toSessionBundle, trashKey, type ServerBundle } from './bundle';
import type { KV } from './kv';
import { LIMITS, processItem, type ItemResult } from './validate';

export interface ApiDeps {
  kv: KV;
  env: Record<string, string | undefined>;
  ip: string;
  now?: () => Date;
  /** Add the Secure attribute to cookies (true on HTTPS deployments). */
  secureCookies: boolean;
}

export interface CollectionSettings {
  demo_open: boolean;
  pilot_open: boolean;
  main_open: boolean;
  affirmations: Partial<Record<'pilot' | 'main', { arrangements_in_place: boolean; materials_approved: boolean; by: string; at: string }>>;
  history: { at: string; by: string; mode: Mode; open: boolean }[];
}

const SETTINGS_KEY = 'settings/collection';
const DEFAULT_SETTINGS: CollectionSettings = { demo_open: true, pilot_open: false, main_open: false, affirmations: {}, history: [] };
const MODES: Mode[] = ['demo', 'pilot', 'main'];
export const APP_VERSION_SERVER = (pkg as { version: string }).version;

const baseHeaders = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...baseHeaders, ...extra } });
const err = (status: number, error: string, extra: Record<string, unknown> = {}) => json(status, { error, ...extra });

export async function getSettings(kv: KV): Promise<CollectionSettings> {
  const e = await kv.get<CollectionSettings>(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...(e?.data ?? {}) };
}

async function readJson(req: Request): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; res: Response }> {
  const text = await req.text();
  if (text.length > LIMITS.maxBodyBytes) return { ok: false, res: err(413, 'payload_too_large') };
  try {
    const body = JSON.parse(text);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object');
    return { ok: true, body };
  } catch {
    return { ok: false, res: err(400, 'invalid_json') };
  }
}

/** Fixed-window counter per hashed IP. Best effort (not atomic), enough to stop casual abuse. */
async function allow(d: ApiDeps, bucket: string, limit: number, windowMs: number): Promise<boolean> {
  const nowMs = (d.now?.() ?? new Date()).getTime();
  const win = Math.floor(nowMs / windowMs);
  const key = `ratelimit/${bucket}/${sha256Hex(`${d.ip}|${signingKey(d.env)}`).slice(0, 24)}/${win}`;
  const cur = await d.kv.get<{ n: number }>(key);
  const n = (cur?.data.n ?? 0) + 1;
  await d.kv.set(key, { n, window_end: new Date((win + 1) * windowMs).toISOString() });
  return n <= limit;
}

function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true; // non-browser clients / same-origin GETs
  try {
    return origin === new URL(req.url).origin;
  } catch {
    return false;
  }
}

function bearer(req: Request): string | null {
  const h = req.headers.get('authorization') ?? '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : null;
}

async function loadSessionForParticipant(d: ApiDeps, req: Request, sessionId: unknown): Promise<{ ok: true; entry: { data: ServerBundle; etag?: string } } | { ok: false; res: Response }> {
  const token = bearer(req);
  if (typeof sessionId !== 'string' || !/^S-\d{8}-[A-Z0-9]{6,12}$/.test(sessionId) || !token) return { ok: false, res: err(401, 'unauthorised') };
  const entry = await d.kv.get<ServerBundle>(sessionKey(sessionId));
  if (!entry) return { ok: false, res: err(404, 'session_not_found') };
  if (!tokenMatches(token, entry.data.token_hash)) return { ok: false, res: err(403, 'forbidden') };
  return { ok: true, entry };
}

function counts(b: ServerBundle) {
  const t = Object.values(b.trials);
  return {
    session_status: b.session.session_status,
    stage: b.session.stage,
    main_answered: t.filter((x) => !x.is_practice && x.trial_status === 'answered').length,
    main_total: b.session.schedule.filter((s) => s.block === 'main').length,
    practice_answered: t.filter((x) => x.is_practice && x.trial_status === 'answered').length,
    answered_trial_ids: t.filter((x) => x.trial_status === 'answered').map((x) => x.trial_id).sort(),
    attempts: Object.keys(b.attempts).length,
    final_attempts: Object.values(b.attempts).filter((a) => a.attempt_status !== 'running').length,
    events: Object.keys(b.events).length,
    last_sync_at: b.last_sync_at,
  };
}

// ---- participant ------------------------------------------------------------------------------

async function startSession(req: Request, d: ApiDeps): Promise<Response> {
  const parsed = await readJson(req);
  if (!parsed.ok) return parsed.res;
  const { mode, participant_id } = parsed.body;
  if (!MODES.includes(mode as Mode)) return err(400, 'invalid_mode');
  const settings = await getSettings(d.kv);
  if (!settings[`${mode as 'demo' | 'pilot' | 'main'}_open`]) return err(403, 'study_link_closed');
  if (mode === 'main' && materialsProblems().length) return err(403, 'main_locked_materials_not_final');
  if (participant_id !== undefined && participant_id !== null && (typeof participant_id !== 'string' || !PARTICIPANT_ID_PATTERN.test(participant_id))) return err(400, 'invalid_participant_id');
  if (!(await allow(d, 'start', 30, 3600_000))) return err(429, 'too_many_sessions_from_this_network');

  const now = d.now?.() ?? new Date();
  const iso = now.toISOString();
  const sessionId = `S-${iso.slice(0, 10).replace(/-/g, '')}-${randomCode(10)}`;
  const pid = (participant_id as string | undefined) || `P-${randomCode(6)}`;
  const seed = randomUint32();
  const token = newSecretToken();
  const aff = mode === 'demo' ? { arrangements_in_place: false, materials_approved: false } : settings.affirmations[mode as 'pilot' | 'main'] ?? { arrangements_in_place: false, materials_approved: false };
  const { session, trials } = buildSession({
    session_id: sessionId,
    started_at: iso,
    participant_id: pid,
    mode: mode as Mode,
    seed,
    conditions: studyConfig.conditions,
    practice_count: studyConfig.practice.trial_count,
    app_version: APP_VERSION_SERVER,
    config_version: studyConfig.config_version,
    config_hash: await configHash(studyConfig),
    materials_version: materials.materials_version,
    materials_status: materials.status,
    display: { user_agent: (req.headers.get('user-agent') ?? '').slice(0, 400), viewport_width: 0, viewport_height: 0, screen_width: 0, screen_height: 0, device_pixel_ratio: 0, color_depth: 0, prefers_reduced_motion: false, est_refresh_hz: null, fullscreen: false },
    calibration: null,
    scale: { scale_mode_configured: studyConfig.scale.mode, scale_mode_used: 'css_one_to_one', css_px_per_opx: 1, calibration_status: 'uncalibrated', css_px_per_mm: null, mm_per_opx: null },
    affirmations: { arrangements_in_place: !!aff.arrangements_in_place, materials_approved: !!aff.materials_approved },
    flags: ['remote_session'],
  });
  session.stage = 'device_check';
  const bundle: ServerBundle = {
    format: BUNDLE_FORMAT,
    token_hash: sha256Hex(token),
    created_at: iso,
    updated_at: iso,
    last_sync_at: null,
    client_pending: null,
    session,
    trials: Object.fromEntries(trials.map((t) => [t.trial_id, t])),
    attempts: {},
    events: {},
    conflicts: [],
    researcher_actions: [],
  };
  const w = await d.kv.set(sessionKey(sessionId), bundle, { onlyIfNew: true });
  if (!w.modified) return err(500, 'session_id_collision_retry');
  return json(201, {
    session_id: sessionId,
    participant_id: pid,
    mode,
    random_seed: seed,
    started_at: iso,
    token,
    schedule: session.schedule,
    schedule_algorithm: session.schedule_algorithm,
    config_version: session.config_version,
    config_hash: session.config_hash,
    materials_version: session.materials_version,
    materials_status: session.materials_status,
    affirmations: session.affirmations,
    app_version: APP_VERSION_SERVER,
  });
}

async function syncSession(req: Request, d: ApiDeps): Promise<Response> {
  const parsed = await readJson(req);
  if (!parsed.ok) return parsed.res;
  const { session_id, items, client_pending } = parsed.body;
  if (!Array.isArray(items) || items.length > LIMITS.maxItemsPerRequest) return err(400, 'invalid_items');
  if (!(await allow(d, 'sync', 600, 600_000))) return err(429, 'too_many_requests');
  let auth = await loadSessionForParticipant(d, req, session_id);
  for (let tryNo = 0; tryNo < 4; tryNo++) {
    if (!auth.ok) return auth.res;
    const b = auth.entry.data;
    const now = (d.now?.() ?? new Date()).toISOString();
    const results: ItemResult[] = items.map((it) => processItem(it, b, now));
    b.last_sync_at = now;
    b.updated_at = now;
    if (typeof client_pending === 'number' && Number.isInteger(client_pending) && client_pending >= 0) b.client_pending = client_pending;
    const w = auth.entry.etag ? await d.kv.set(sessionKey(b.session.session_id), b, { onlyIfMatch: auth.entry.etag }) : await d.kv.set(sessionKey(b.session.session_id), b);
    if (w.modified) return json(200, { results, server: counts(b) });
    auth = await loadSessionForParticipant(d, req, session_id); // concurrent write: reload and re-apply
  }
  return err(409, 'concurrent_update_retry_later');
}

async function sessionStatus(req: Request, d: ApiDeps, url: URL): Promise<Response> {
  const auth = await loadSessionForParticipant(d, req, url.searchParams.get('session_id'));
  if (!auth.ok) return auth.res;
  return json(200, { session_id: auth.entry.data.session.session_id, ...counts(auth.entry.data) });
}

// ---- researcher -------------------------------------------------------------------------------

const NAME_PATTERN = /^[\p{L}][\p{L} .'-]{0,39}$/u;

function currentResearcher(req: Request, d: ApiDeps): string | null {
  if (researcherConfigProblem(d.env)) return null;
  const v = verifyToken(readCookie(req.headers.get('cookie')), signingKey(d.env), (d.now?.() ?? new Date()).getTime());
  return v && NAME_PATTERN.test(v.u) ? v.u : null;
}

async function loadAllBundles(d: ApiDeps, prefix = 'sessions/'): Promise<ServerBundle[]> {
  const keys = await d.kv.list(prefix);
  const out: ServerBundle[] = [];
  for (let i = 0; i < keys.length; i += 16) {
    const chunk = await Promise.all(keys.slice(i, i + 16).map((k) => d.kv.get<ServerBundle>(k)));
    for (const e of chunk) if (e?.data?.format === BUNDLE_FORMAT) out.push(e.data);
  }
  return out;
}

function summaryRow(b: ServerBundle, nowMs: number) {
  const s = b.session;
  const sum = summarize(b, nowMs);
  const attempts = Object.values(b.attempts);
  return {
    session_id: s.session_id,
    participant_id: s.participant_id,
    mode: s.mode,
    session_status: s.session_status,
    stage: s.stage,
    started_at: s.started_at,
    ...sum,
    main_total: s.schedule.filter((x) => x.block === 'main').length,
    invalid_attempts: attempts.filter((a) => a.is_valid === false).length,
    replays: Object.values(b.trials).reduce((n, t) => n + t.replay_count, 0),
    calibration_status: s.scale.calibration_status,
    calibration_method: s.calibration?.method ?? null,
    flags: s.flags,
  };
}

async function researcherRoutes(req: Request, d: ApiDeps, url: URL, path: string): Promise<Response> {
  const cfgErr = researcherConfigProblem(d.env);
  if (cfgErr) return err(503, 'researcher_access_not_configured', { detail: cfgErr });
  if (req.method === 'POST' && req.headers.get('x-study2-csrf') !== '1') return err(403, 'csrf_header_missing');
  const nowDate = d.now?.() ?? new Date();

  if (path === '/api/researcher/login' && req.method === 'POST') {
    if (!(await allow(d, 'login', 10, 15 * 60_000))) return err(429, 'too_many_login_attempts');
    const parsed = await readJson(req);
    if (!parsed.ok) return parsed.res;
    // "name" only labels actions in the activity log (who opened a link, etc.); the password is the credential.
    const { name, password } = parsed.body;
    if (typeof name !== 'string' || typeof password !== 'string' || password.length > 256) return err(400, 'invalid_credentials_format');
    const cleanName = name.trim();
    if (!NAME_PATTERN.test(cleanName)) return err(400, 'invalid_name');
    if (!checkPassword(password, d.env.RESEARCHER_PASSWORD as string)) return err(401, 'invalid_credentials');
    const token = signToken({ u: cleanName, exp: nowDate.getTime() + COOKIE_MAX_AGE_S * 1000 }, signingKey(d.env));
    return json(200, { username: cleanName }, { 'set-cookie': sessionCookie(token, d.secureCookies) });
  }
  if (path === '/api/researcher/logout' && req.method === 'POST') return json(200, { ok: true }, { 'set-cookie': clearCookie(d.secureCookies) });

  const user = currentResearcher(req, d);
  if (!user) return err(401, 'login_required');
  const nowMs = nowDate.getTime();

  if (path === '/api/researcher/me') return json(200, { username: user });

  if (path === '/api/researcher/sessions' && req.method === 'GET') {
    const mode = url.searchParams.get('mode');
    const rows = (await loadAllBundles(d)).filter((b) => !mode || b.session.mode === mode).map((b) => summaryRow(b, nowMs));
    rows.sort((a, b) => b.started_at.localeCompare(a.started_at));
    return json(200, { sessions: rows });
  }

  if (path === '/api/researcher/session' && req.method === 'GET') {
    const e = await d.kv.get<ServerBundle>(sessionKey(url.searchParams.get('id') ?? ''));
    if (!e) return err(404, 'session_not_found');
    const { token_hash: _t, ...rest } = e.data;
    void _t;
    return json(200, { bundle: toSessionBundle(e.data, nowMs), conflicts: rest.conflicts, researcher_actions: rest.researcher_actions });
  }

  if (path === '/api/researcher/export' && req.method === 'GET') {
    const scopeKind = url.searchParams.get('scope');
    let scope: ExportScope;
    let bundles: ServerBundle[];
    if (scopeKind === 'session') {
      const id = url.searchParams.get('id') ?? '';
      const e = await d.kv.get<ServerBundle>(sessionKey(id));
      if (!e) return err(404, 'session_not_found');
      scope = { kind: 'session', session_id: id };
      bundles = [e.data];
    } else {
      const mode = url.searchParams.get('mode') as Mode;
      if (!MODES.includes(mode)) return err(400, 'invalid_mode');
      scope = { kind: 'mode', mode };
      bundles = (await loadAllBundles(d)).filter((b) => b.session.mode === mode);
    }
    const files = buildExportFiles({
      scope,
      bundles: bundles.map((b) => toSessionBundle(b, nowMs)),
      appVersion: APP_VERSION_SERVER,
      config: studyConfig,
      materialsMeta: { materials_version: materials.materials_version, status: materials.status },
      calibrationProfile: null,
      exportedAt: nowDate.toISOString(),
    });
    if (url.searchParams.get('format') === 'json') {
      return new Response(files.files['export.json'], { status: 200, headers: { ...baseHeaders, 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="${files.baseName}.json"` } });
    }
    return new Response(exportZip(files), { status: 200, headers: { ...baseHeaders, 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${files.baseName}.zip"` } });
  }

  if (path === '/api/researcher/settings') {
    const settings = await getSettings(d.kv);
    if (req.method === 'GET') return json(200, { settings, materials_problems: materialsProblems(), materials_version: materials.materials_version, materials_status: materials.status, config_version: studyConfig.config_version });
    if (req.method === 'POST') {
      const parsed = await readJson(req);
      if (!parsed.ok) return parsed.res;
      const { mode, open, arrangements_in_place, materials_approved } = parsed.body;
      if (!MODES.includes(mode as Mode) || typeof open !== 'boolean') return err(400, 'invalid_settings');
      if (open && mode !== 'demo' && !(arrangements_in_place === true && materials_approved === true)) return err(400, 'affirmations_required');
      if (open && mode === 'main' && materialsProblems().length) return err(400, 'main_locked_materials_not_final', { problems: materialsProblems() });
      const at = nowDate.toISOString();
      settings[`${mode as Mode & ('demo' | 'pilot' | 'main')}_open`] = open;
      if (open && mode !== 'demo') settings.affirmations[mode as 'pilot' | 'main'] = { arrangements_in_place: true, materials_approved: true, by: user, at };
      settings.history = [...settings.history, { at, by: user, mode: mode as Mode, open }].slice(-200);
      await d.kv.set(SETTINGS_KEY, settings);
      return json(200, { settings });
    }
  }

  if (path === '/api/researcher/trash' && req.method === 'GET') {
    const rows = (await loadAllBundles(d, 'trash/')).map((b) => summaryRow(b, nowMs));
    return json(200, { sessions: rows });
  }

  if (req.method === 'POST' && ['/api/researcher/session/terminate', '/api/researcher/session/trash', '/api/researcher/session/restore'].includes(path)) {
    const parsed = await readJson(req);
    if (!parsed.ok) return parsed.res;
    const { session_id, confirm_session_id } = parsed.body;
    if (typeof session_id !== 'string' || session_id !== confirm_session_id) return err(400, 'confirmation_does_not_match');
    const action = path.split('/').pop() as string;
    const fromKey = action === 'restore' ? trashKey(session_id) : sessionKey(session_id);
    const e = await d.kv.get<ServerBundle>(fromKey);
    if (!e) return err(404, 'session_not_found');
    const b = e.data;
    b.researcher_actions = [...b.researcher_actions, { at: nowDate.toISOString(), by: user, action }];
    if (action === 'terminate') {
      if (b.session.session_status !== 'in_progress') return err(409, 'session_not_in_progress');
      b.session.session_status = 'terminated_by_researcher';
      b.session.ended_at = nowDate.toISOString();
      await d.kv.set(sessionKey(session_id), b);
      return json(200, { ok: true });
    }
    // trash / restore never hard-delete: the document is copied first, then the source key removed
    const toKey = action === 'restore' ? sessionKey(session_id) : trashKey(session_id);
    const w = await d.kv.set(toKey, b, { onlyIfNew: true });
    if (!w.modified) return err(409, 'target_exists');
    await d.kv.delete(fromKey);
    return json(200, { ok: true });
  }

  return err(404, 'not_found');
}

// ---- router -----------------------------------------------------------------------------------

export async function handleApi(req: Request, d: ApiDeps): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '');
  try {
    if (req.method !== 'GET' && req.method !== 'POST') return err(405, 'method_not_allowed');
    if (req.method === 'POST' && !sameOrigin(req)) return err(403, 'cross_origin_request_rejected');
    if (path === '/api/session/start' && req.method === 'POST') return await startSession(req, d);
    if (path === '/api/session/sync' && req.method === 'POST') return await syncSession(req, d);
    if (path === '/api/session/status' && req.method === 'GET') return await sessionStatus(req, d, url);
    if (path === '/api/study/status' && req.method === 'GET') {
      const mode = url.searchParams.get('mode') as Mode;
      if (!MODES.includes(mode)) return err(400, 'invalid_mode');
      const s = await getSettings(d.kv);
      const open = s[`${mode as 'demo' | 'pilot' | 'main'}_open`] && !(mode === 'main' && materialsProblems().length);
      return json(200, { mode, open });
    }
    if (path.startsWith('/api/researcher/')) return await researcherRoutes(req, d, url, path);
    if (path === '/api/health') return json(200, { ok: true, app_version: APP_VERSION_SERVER });
    return err(404, 'not_found');
  } catch (e) {
    console.error('API error', e);
    return err(500, 'server_error');
  }
}
