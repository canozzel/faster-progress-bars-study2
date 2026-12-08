import { describe, expect, it } from 'vitest';
import { handleApi, type ApiDeps } from '../server/api';
import { MemoryKV } from '../server/kv';
import { parseCsv } from '../src/data/csv';
import { chosenCondition } from '../src/engine/session-factory';
import type { AttemptRecord, TrialRecord } from '../src/types';

const ORIGIN = 'https://study.example';
const PW = 'correct horse battery staple';

function deps(over: Partial<ApiDeps> = {}): ApiDeps {
  return { kv: new MemoryKV(), env: { RESEARCHER_PASSWORD: PW }, ip: '203.0.113.7', secureCookies: true, ...over };
}

async function call(d: ApiDeps, method: string, path: string, o: { body?: unknown; token?: string; cookie?: string; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { ...(o.headers ?? {}) };
  if (o.body !== undefined) headers['content-type'] = 'application/json';
  if (o.token) headers.authorization = `Bearer ${o.token}`;
  if (o.cookie) headers.cookie = o.cookie;
  const r = await handleApi(new Request(ORIGIN + path, { method, headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) }), d);
  const text = r.headers.get('content-type')?.includes('json') ? await r.text() : '';
  return { status: r.status, body: text ? JSON.parse(text) : null, res: r };
}

async function login(d: ApiDeps): Promise<string> {
  const r = await call(d, 'POST', '/api/researcher/login', { body: { name: 'Can', password: PW }, headers: { 'x-study2-csrf': '1' } });
  expect(r.status).toBe(200);
  const sc = r.res.headers.get('set-cookie') as string;
  expect(sc).toMatch(/HttpOnly/);
  expect(sc).toMatch(/Secure/);
  expect(sc).toMatch(/SameSite=Strict/);
  return sc.split(';')[0];
}

async function open(d: ApiDeps, cookie: string, mode: string) {
  return call(d, 'POST', '/api/researcher/settings', { cookie, headers: { 'x-study2-csrf': '1' }, body: { mode, open: true, arrangements_in_place: true, materials_approved: true } });
}

async function start(d: ApiDeps, mode = 'demo', pid?: string) {
  const r = await call(d, 'POST', '/api/session/start', { body: { mode, participant_id: pid } });
  expect(r.status).toBe(201);
  return r.body as { session_id: string; token: string; participant_id: string; schedule: { trial_id: string; block: string; trial_index: number; first_condition: string; second_condition: string }[]; mode: string };
}

function trialFrom(s: Awaited<ReturnType<typeof start>>, i: number, response: 'first' | 'second' | 'equal' | null): TrialRecord {
  const sch = s.schedule[i];
  return {
    trial_uid: `${s.session_id}/${sch.trial_id}`, session_id: s.session_id, participant_id: s.participant_id, mode: s.mode as 'demo', trial_id: sch.trial_id, block: sch.block as 'main',
    trial_index: sch.trial_index, is_practice: sch.block === 'practice', first_condition: sch.first_condition as 'still', second_condition: sch.second_condition as 'still',
    is_self_comparison: sch.first_condition === sch.second_condition, response, chosen_condition: response ? chosenCondition(sch as never, response) : null,
    replay_count: 0, presentation_attempt_count: response ? 1 : 0, interrupted_attempt_count: 0, response_time_ms: response ? 900 : null,
    final_response_timestamp: response ? '2026-11-13T10:00:00.000Z' : null, trial_status: response ? 'answered' : 'pending', responded_after_valid_presentation: response ? true : null, flags: [],
  };
}

function attemptFrom(t: TrialRecord, status: 'running' | 'completed' | 'interrupted', n = 1): AttemptRecord {
  const bar = (position: 'first' | 'second', condition: string) => ({ position, condition, requested_ms: 5000, nominal_start_ms: position === 'first' ? 0 : 5000, first_frame_ms: 0, completion_frame_ms: 5016, observed_ms: 5016, frame_count: 300, mean_frame_interval_ms: 16.67, max_frame_interval_ms: 17, long_frame_count: 0 });
  return {
    attempt_id: `${t.trial_uid}/A0${n}-x`, session_id: t.session_id, participant_id: t.participant_id, mode: t.mode, trial_uid: t.trial_uid, trial_id: t.trial_id, block: t.block,
    attempt_number: n, attempt_kind: 'initial', attempt_status: status, is_valid: status === 'running' ? null : status === 'completed', invalid_reason: status === 'interrupted' ? 'window_blur' : null,
    flags: [], started_at: '2026-11-13T10:00:00.000Z', perf_origin_ms: 1000, first_condition: t.first_condition, second_condition: t.second_condition, requested_bar_ms: 5000, inter_bar_ms: 0,
    bars: status === 'running' ? [] : ([bar('first', t.first_condition), bar('second', t.second_condition)] as AttemptRecord['bars']), attempt_max_frame_interval_ms: 17, device_pixel_ratio: 2, viewport_width: 1440, viewport_height: 900,
  };
}

const item = (kind: string, id: string, data: unknown, rev = 1) => ({ key: `${kind}:${id}`, rev, kind, data });
const sync = (d: ApiDeps, s: { session_id: string; token: string }, items: unknown[], token = s.token, sid = s.session_id) => call(d, 'POST', '/api/session/sync', { token, body: { session_id: sid, items, client_pending: 0 } });

describe('participant API', () => {
  it('only the demo link is open by default; main is locked while materials are DRAFT', async () => {
    const d = deps();
    expect((await call(d, 'GET', '/api/study/status?mode=demo')).body.open).toBe(true);
    expect((await call(d, 'GET', '/api/study/status?mode=pilot')).body.open).toBe(false);
    expect((await call(d, 'GET', '/api/study/status?mode=main')).body.open).toBe(false);
    expect((await call(d, 'POST', '/api/session/start', { body: { mode: 'main' } })).status).toBe(403);
    expect((await call(d, 'POST', '/api/session/start', { body: { mode: 'pilot' } })).status).toBe(403);
    expect((await call(d, 'POST', '/api/session/start', { body: { mode: 'hack' } })).status).toBe(400);
  });

  it('start creates a server-side schedule (49 main + practice), and stores only a hash of the token', async () => {
    const d = deps();
    const s = await start(d, 'demo', 'P-ABC12');
    expect(s.session_id).toMatch(/^S-\d{8}-[A-Z0-9]{10}$/);
    expect(s.participant_id).toBe('P-ABC12');
    expect(s.schedule.filter((x) => x.block === 'main')).toHaveLength(49);
    expect(new Set(s.schedule.filter((x) => x.block === 'main').map((x) => `${x.first_condition}>${x.second_condition}`)).size).toBe(49);
    const raw = JSON.stringify(await (d.kv as MemoryKV).get(`sessions/${s.session_id}`));
    expect(raw).not.toContain(s.token);
    expect((await call(d, 'POST', '/api/session/start', { body: { mode: 'demo', participant_id: 'jane.doe@example.com' } })).status).toBe(400);
  });

  it('trial upload is idempotent: duplicates acknowledged, conflicting re-sends kept out, original preserved', async () => {
    const d = deps();
    const s = await start(d);
    const i = s.schedule.findIndex((x) => x.block === 'main');
    const t = trialFrom(s, i, 'first');
    const r1 = await sync(d, s, [item('trial', t.trial_id, t)]);
    expect(r1.body.results[0].status).toBe('stored');
    const r2 = await sync(d, s, [item('trial', t.trial_id, t, 2)]);
    expect(r2.body.results[0].status).toBe('duplicate');
    const changed = { ...t, response: 'second', chosen_condition: t.second_condition };
    const r3 = await sync(d, s, [item('trial', t.trial_id, changed, 3)]);
    expect(r3.body.results[0].status).toBe('conflict');
    const pending = trialFrom(s, i, null);
    expect((await sync(d, s, [item('trial', t.trial_id, pending, 4)])).body.results[0].status).toBe('duplicate');
    const st = await call(d, 'GET', `/api/session/status?session_id=${s.session_id}`, { token: s.token });
    expect(st.body.main_answered).toBe(1);
    expect(st.body.answered_trial_ids).toEqual([t.trial_id]);
    const cookie = await login(d);
    const detail = await call(d, 'GET', `/api/researcher/session?id=${s.session_id}`, { cookie });
    expect(detail.body.bundle.trials.find((x: TrialRecord) => x.trial_id === t.trial_id).response).toBe('first');
    expect(detail.body.conflicts).toHaveLength(1);
  });

  it('rejects records that do not match the session schedule or are malformed', async () => {
    const d = deps();
    const s = await start(d);
    const i = s.schedule.findIndex((x) => x.block === 'main' && x.first_condition !== x.second_condition);
    const t = trialFrom(s, i, 'first');
    const cases: [string, unknown][] = [
      ['unknown trial', { ...t, trial_id: 'M_99', trial_uid: `${s.session_id}/M_99` }],
      ['swapped conditions', { ...t, first_condition: t.second_condition, second_condition: t.first_condition }],
      ['bad response', { ...t, response: 'faster' }],
      ['chosen mismatch', { ...t, chosen_condition: t.second_condition }],
      ['other session id', { ...t, session_id: 'S-20260101-AAAAAAAAAA' }],
      ['wrong mode', { ...t, mode: 'main' }],
      ['answered without presentation', { ...t, presentation_attempt_count: 0 }],
    ];
    for (const [, data] of cases) {
      const r = await sync(d, s, [item('trial', 'x', data)]);
      expect(r.body.results[0].status).toBe('rejected');
    }
    expect((await sync(d, s, [{ nonsense: true }])).body.results[0].status).toBe('rejected');
    const a = attemptFrom(t, 'completed');
    expect((await sync(d, s, [item('attempt', a.attempt_id, { ...a, requested_bar_ms: 3000 })])).body.results[0].status).toBe('rejected');
    expect((await sync(d, s, [item('attempt', a.attempt_id, { ...a, attempt_id: 'S-x/evil' })])).body.results[0].status).toBe('rejected');
  });

  it('attempts: running → final stored, stale running copy ignored, conflicting final kept out', async () => {
    const d = deps();
    const s = await start(d);
    const t = trialFrom(s, 5, null);
    const run = attemptFrom(t, 'running');
    const fin = attemptFrom(t, 'completed');
    expect((await sync(d, s, [item('attempt', run.attempt_id, run)])).body.results[0].status).toBe('stored');
    expect((await sync(d, s, [item('attempt', fin.attempt_id, fin, 2)])).body.results[0].status).toBe('stored');
    expect((await sync(d, s, [item('attempt', run.attempt_id, run, 3)])).body.results[0].status).toBe('duplicate');
    expect((await sync(d, s, [item('attempt', fin.attempt_id, fin, 4)])).body.results[0].status).toBe('duplicate');
    const other = { ...attemptFrom(t, 'interrupted'), attempt_id: fin.attempt_id };
    expect((await sync(d, s, [item('attempt', fin.attempt_id, other, 5)])).body.results[0].status).toBe('conflict');
  });

  it('events are idempotent by event_uid', async () => {
    const d = deps();
    const s = await start(d);
    const e = { session_id: s.session_id, event_uid: '0f8e7a2c-1111-4222-8333-444455556666', trial_uid: null, attempt_id: null, type: 'consent_given', wall_time: '2026-11-13T10:00:00.000Z', perf_ms: 12.5, detail: {} };
    expect((await sync(d, s, [item('event', e.event_uid, e)])).body.results[0].status).toBe('stored');
    expect((await sync(d, s, [item('event', e.event_uid, e, 2)])).body.results[0].status).toBe('duplicate');
    expect((await sync(d, s, [item('event', 'x', { ...e, event_uid: 'bad uid!' })])).body.results[0].status).toBe('rejected');
  });

  it('session snapshots cannot change seed/schedule, and a completed status cannot be reverted', async () => {
    const d = deps();
    const s = await start(d);
    const cookie = await login(d);
    const server = (await call(d, 'GET', `/api/researcher/session?id=${s.session_id}`, { cookie })).body.bundle.session;
    delete server.server;
    const snap = { ...server, stage: 'debrief', session_status: 'completed', completed_at: '2026-11-13T11:00:00.000Z', ended_at: '2026-11-13T11:00:00.000Z' };
    expect((await sync(d, s, [item('session', s.session_id, { ...snap, random_seed: 1 })])).body.results[0].status).toBe('rejected');
    expect((await sync(d, s, [item('session', s.session_id, { ...snap, schedule: [...snap.schedule].reverse() })])).body.results[0].status).toBe('rejected');
    expect((await sync(d, s, [item('session', s.session_id, snap, 2)])).body.results[0].status).toBe('stored');
    const late = { ...snap, session_status: 'in_progress', stage: 'main' };
    await sync(d, s, [item('session', s.session_id, late, 3)]);
    const after = (await call(d, 'GET', `/api/researcher/session?id=${s.session_id}`, { cookie })).body.bundle.session;
    expect(after.session_status).toBe('completed');
  });

  it('a participant cannot read or write another session', async () => {
    const d = deps();
    const a = await start(d);
    const b = await start(d);
    const t = trialFrom(b, 3, 'equal');
    expect((await sync(d, a, [item('trial', t.trial_id, t)], a.token, b.session_id)).status).toBe(403);
    expect((await call(d, 'GET', `/api/session/status?session_id=${b.session_id}`, { token: a.token })).status).toBe(403);
    expect((await call(d, 'GET', `/api/session/status?session_id=${b.session_id}`)).status).toBe(401);
    // a's own token cannot plant b's records into a's session either
    expect((await sync(d, a, [item('trial', t.trial_id, t)])).body.results[0].status).toBe('rejected');
    expect((await call(d, 'GET', '/api/researcher/sessions', { token: a.token })).status).toBe(401);
  });

  it('rejects cross-origin POSTs and limits session creation per network', async () => {
    const d = deps();
    expect((await call(d, 'POST', '/api/session/start', { body: { mode: 'demo' }, headers: { origin: 'https://evil.example' } })).status).toBe(403);
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await call(d, 'POST', '/api/session/start', { body: { mode: 'demo' } })).status;
    expect(last).toBe(429);
  });
});

describe('researcher API', () => {
  it('fails closed when credentials are not configured', async () => {
    const d = deps({ env: {} });
    expect((await call(d, 'GET', '/api/researcher/sessions')).status).toBe(503);
    expect((await call(d, 'POST', '/api/researcher/login', { body: { name: 'Can', password: PW }, headers: { 'x-study2-csrf': '1' } })).status).toBe(503);
    const short = deps({ env: { RESEARCHER_PASSWORD: 'short' } });
    const r = await call(short, 'GET', '/api/researcher/sessions');
    expect(r.status).toBe(503);
    expect(r.body.detail).toMatch(/at least 12/);
  });

  it('requires login; wrong passwords and forged cookies are refused', async () => {
    const d = deps();
    expect((await call(d, 'GET', '/api/researcher/sessions')).status).toBe(401);
    expect((await call(d, 'POST', '/api/researcher/login', { body: { name: 'Can', password: 'wrong' }, headers: { 'x-study2-csrf': '1' } })).status).toBe(401);
    expect((await call(d, 'POST', '/api/researcher/login', { body: { name: '', password: PW }, headers: { 'x-study2-csrf': '1' } })).status).toBe(400);
    expect((await call(d, 'POST', '/api/researcher/login', { body: { name: 'Can', password: PW } })).status).toBe(403); // no CSRF header
    const forged = `study2_researcher=${Buffer.from(JSON.stringify({ u: 'can', exp: Date.now() + 1e7 })).toString('base64url')}.AAAA`;
    expect((await call(d, 'GET', '/api/researcher/sessions', { cookie: forged })).status).toBe(401);
    const cookie = await login(d);
    expect((await call(d, 'GET', '/api/researcher/me', { cookie })).body.username).toBe('Can');
    // expired token
    const later = deps({ kv: d.kv, now: () => new Date(Date.now() + 9 * 3600_000) });
    expect((await call(later, 'GET', '/api/researcher/me', { cookie })).status).toBe(401);
    // changing the password invalidates existing login cookies
    const changed = deps({ kv: d.kv, env: { RESEARCHER_PASSWORD: 'a completely new password' } });
    expect((await call(changed, 'GET', '/api/researcher/me', { cookie })).status).toBe(401);
  });

  it('limits login attempts', async () => {
    const d = deps();
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await call(d, 'POST', '/api/researcher/login', { body: { name: 'Can', password: 'nope' }, headers: { 'x-study2-csrf': '1' } })).status;
    expect(last).toBe(429);
  });

  it('opening pilot needs both affirmations; main stays locked with DRAFT materials', async () => {
    const d = deps();
    const cookie = await login(d);
    expect((await call(d, 'POST', '/api/researcher/settings', { cookie, body: { mode: 'pilot', open: true } })).status).toBe(403); // CSRF header missing
    expect((await call(d, 'POST', '/api/researcher/settings', { cookie, headers: { 'x-study2-csrf': '1' }, body: { mode: 'pilot', open: true } })).status).toBe(400);
    expect((await open(d, cookie, 'pilot')).status).toBe(200);
    expect((await call(d, 'GET', '/api/study/status?mode=pilot')).body.open).toBe(true);
    expect((await open(d, cookie, 'main')).status).toBe(400);
    const s = await start(d, 'pilot');
    const detail = await call(d, 'GET', `/api/researcher/session?id=${s.session_id}`, { cookie });
    expect(detail.body.bundle.session.affirmations).toEqual({ arrangements_in_place: true, materials_approved: true });
  });

  it('exports are filtered by mode and match the stored records; trash needs typed confirmation', async () => {
    const d = deps();
    const cookie = await login(d);
    await open(d, cookie, 'pilot');
    const demo = await start(d, 'demo');
    const pilot = await start(d, 'pilot');
    const td = trialFrom(demo, 4, 'second');
    const tp = trialFrom(pilot, 4, 'equal');
    await sync(d, demo, [item('trial', td.trial_id, td)]);
    await sync(d, pilot, [item('trial', tp.trial_id, tp)]);
    const ex = await call(d, 'GET', '/api/researcher/export?scope=mode&mode=pilot&format=json', { cookie });
    expect(ex.status).toBe(200);
    expect(ex.body.sessions).toHaveLength(1);
    expect(ex.body.sessions[0].session.session_id).toBe(pilot.session_id);
    expect(ex.body.sessions[0].trials.find((t: TrialRecord) => t.trial_id === tp.trial_id).response).toBe('equal');
    const zip = await handleApi(new Request(`${ORIGIN}/api/researcher/export?scope=mode&mode=demo`, { headers: { cookie } }), d);
    expect(zip.headers.get('content-type')).toBe('application/zip');
    const bytes = new Uint8Array(await zip.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain(demo.session_id);
    expect(text).not.toContain(pilot.session_id);
    expect(text).not.toContain('token_hash');
    // trash / restore
    const bad = await call(d, 'POST', '/api/researcher/session/trash', { cookie, headers: { 'x-study2-csrf': '1' }, body: { session_id: demo.session_id, confirm_session_id: 'nope' } });
    expect(bad.status).toBe(400);
    const ok = await call(d, 'POST', '/api/researcher/session/trash', { cookie, headers: { 'x-study2-csrf': '1' }, body: { session_id: demo.session_id, confirm_session_id: demo.session_id } });
    expect(ok.status).toBe(200);
    expect((await call(d, 'GET', '/api/researcher/sessions', { cookie })).body.sessions.map((r: { session_id: string }) => r.session_id)).toEqual([pilot.session_id]);
    expect((await call(d, 'GET', '/api/researcher/trash', { cookie })).body.sessions).toHaveLength(1);
    await call(d, 'POST', '/api/researcher/session/restore', { cookie, headers: { 'x-study2-csrf': '1' }, body: { session_id: demo.session_id, confirm_session_id: demo.session_id } });
    expect((await call(d, 'GET', '/api/researcher/sessions', { cookie })).body.sessions).toHaveLength(2);
    // sessions.csv carries the server sync columns
    const files = new TextDecoder().decode(new Uint8Array(await (await handleApi(new Request(`${ORIGIN}/api/researcher/export?scope=session&id=${pilot.session_id}`, { headers: { cookie } }), d)).arrayBuffer()));
    const csvStart = files.indexOf('session_id,participant_id');
    const header = parseCsv(files.slice(csvStart, files.indexOf('\r\n', csvStart)))[0];
    expect(header).toContain('sync_state');
  });
});
