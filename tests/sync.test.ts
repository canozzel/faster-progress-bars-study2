import { IDBFactory } from 'fake-indexeddb';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getStore } from '@netlify/blobs';
import { BlobsServer } from '@netlify/blobs/server';
import { handleApi, type ApiDeps } from '../server/api';
import { BlobsKV, MemoryKV, type KV } from '../server/kv';
import { studyConfig } from '../src/config';
import { Store } from '../src/data/store';
import { mulberry32 } from '../src/core/schedule';
import type { Api, ServerCounts, StartResponse, SyncResponse } from '../src/sync/api-client';
import { localSessionFromStart } from '../src/sync/remote-session';
import { SyncManager } from '../src/sync/sync-manager';
import { TrialRunner, type RunnerState } from '../src/engine/runner';
import type { DisplayInfo, ResponseCode } from '../src/types';
import { SimClock, tick, until } from './helpers';

const ORIGIN = 'https://study.example';
const display: DisplayInfo = { user_agent: 'vitest', viewport_width: 1440, viewport_height: 900, screen_width: 1440, screen_height: 900, device_pixel_ratio: 2, color_depth: 24, prefers_reduced_motion: false, est_refresh_hz: 60, fullscreen: false };
let n = 0;

/** Api implementation that calls the real server handler in-process, with optional injected failures. */
function inProcessApi(d: ApiDeps, o: { fail?: () => boolean; onSync?: () => void } = {}): Api & { calls: number; failures: number } {
  const send = async (method: string, path: string, body?: unknown, token?: string) => {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (token) headers.authorization = `Bearer ${token}`;
    const r = await handleApi(new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), d);
    const j = await r.json();
    if (!r.ok) throw new Error(`${r.status} ${j.error}`);
    return j;
  };
  const self = {
    calls: 0,
    failures: 0,
    studyStatus: (mode: string) => send('GET', `/api/study/status?mode=${mode}`),
    start: (mode: string, pid: string | null) => send('POST', '/api/session/start', { mode, participant_id: pid ?? undefined }) as Promise<StartResponse>,
    sync: async (sid: string, token: string, items: { key: string; rev: number; kind: string; data: unknown }[], pending: number) => {
      self.calls++;
      o.onSync?.();
      if (o.fail?.()) {
        self.failures++;
        throw new Error('simulated network failure');
      }
      return send('POST', '/api/session/sync', { session_id: sid, client_pending: pending, items: items.map((i) => ({ key: i.key, rev: i.rev, kind: i.kind, data: i.data })) }, token) as Promise<SyncResponse>;
    },
    status: (sid: string, token: string) => send('GET', `/api/session/status?session_id=${sid}`, undefined, token) as Promise<ServerCounts & { session_id: string }>,
  };
  return self as unknown as Api & { calls: number; failures: number };
}

function depsFor(kv: KV): ApiDeps {
  return { kv, env: { RESEARCHER_PASSWORD: 'test-password-123' }, ip: '198.51.100.1', secureCookies: true };
}

async function setup(kv: KV = new MemoryKV(), apiOpts: Parameters<typeof inProcessApi>[1] = {}) {
  const d = depsFor(kv);
  const api = inProcessApi(d, apiOpts);
  const factory = new IDBFactory();
  const dbName = `sync-${++n}`;
  const store = await Store.open(factory, dbName, { outbox: true });
  const r = await api.start('demo', null);
  const { session, trials } = localSessionFromStart(r, display);
  await store.createSession(session, trials);
  const sync = new SyncManager(store, api, r.session_id, r.token, (fn) => setTimeout(fn, 0));
  return { d, api, store, factory, dbName, r, session, trials, sync };
}

async function flushUntilEmpty(sync: SyncManager, store: Store, sid: string, max = 200) {
  for (let i = 0; i < max; i++) {
    await sync.flush();
    if ((await store.countOutbox(sid)).pending === 0) return;
    await new Promise((r) => setTimeout(r, 1));
  }
  throw new Error('outbox did not drain');
}

describe('outbox + sync manager + real server handler', () => {
  it('local writes enqueue atomically; a newer copy replaces an unsent one; stale acks keep the newer copy', async () => {
    const { store, r, trials, session } = await setup();
    const t = trials.find((x) => !x.is_practice)!;
    await store.putTrialAndSession({ ...t, replay_count: 1 }, session);
    const first = (await store.listOutbox(r.session_id, 100)).find((i) => i.key === `trial:${t.trial_id}`)!;
    await store.putTrialAndSession({ ...t, replay_count: 2 }, session);
    const items = (await store.listOutbox(r.session_id, 100)).filter((i) => i.key === `trial:${t.trial_id}`);
    expect(items).toHaveLength(1);
    expect((items[0].data as typeof t).replay_count).toBe(2);
    await store.applyOutboxResults([{ key: first.key, rev: first.rev, status: 'stored' }]); // ack of the OLD revision
    expect((await store.listOutbox(r.session_id, 100)).some((i) => i.key === `trial:${t.trial_id}`)).toBe(true);
  });

  it('full 49-trial session with 35 % failed uploads: no request starts during presentations, nothing lost, nothing duplicated', async () => {
    const rand = mulberry32(99);
    let runnerState: RunnerState = 'idle';
    let syncDuringPresentation = 0;
    const kv = new MemoryKV();
    const env = await setup(kv, { fail: () => rand() < 0.35, onSync: () => runnerState === 'presenting' && syncDuringPresentation++ });
    const { store, r, session, trials, sync, api, d } = env;
    const clock = new SimClock(60);
    const runner = new TrialRunner({
      store, clock, sleep: clock.sleep, config: studyConfig, session,
      view: {
        onFrame: () => undefined,
        onState: (s) => {
          runnerState = s;
          if (s === 'presenting') sync.pause();
          else sync.resume();
        },
      },
      displaySnapshot: () => ({ device_pixel_ratio: 2, viewport_width: 1440, viewport_height: 900 }),
      checkDisplay: () => null,
    });
    const codes: ResponseCode[] = ['first', 'second', 'equal'];
    for (const block of ['practice', 'main'] as const) {
      let done: string | null = null;
      void runner.runBlock(block, trials).then((o) => (done = o));
      let k = 0;
      while (done === null) {
        await until(() => runner.state === 'awaiting_response' || done !== null);
        if (done !== null) break;
        if (block === 'main' && k === 7) {
          runner.replay();
          await until(() => runner.state === 'awaiting_response');
        }
        runner.respond(codes[k++ % 3]);
        await tick();
      }
    }
    session.session_status = 'completed';
    session.stage = 'debrief';
    session.completed_at = session.ended_at = new Date().toISOString();
    await store.putSession(session);
    await flushUntilEmpty(sync, store, r.session_id);
    expect(api.failures).toBeGreaterThan(0);
    expect(syncDuringPresentation).toBe(0);

    const server = await sync.verifyWithServer();
    expect(server?.main_answered).toBe(49);
    expect(server?.practice_answered).toBe(2);
    expect(server?.session_status).toBe('completed');
    const localTrials = await store.getTrials(r.session_id);
    const localAttempts = await store.getAttempts(r.session_id);
    expect(server?.final_attempts).toBe(localAttempts.length);
    const bundle = (await kv.get<{ trials: Record<string, { response: string }> }>(`sessions/${r.session_id}`))!.data;
    for (const t of localTrials) expect(bundle.trials[t.trial_id].response).toBe(t.response);

    // Re-send everything: all acknowledged as duplicates, counts unchanged.
    for (const t of localTrials) await store.putTrial(t);
    await flushUntilEmpty(sync, store, r.session_id);
    const again = await sync.verifyWithServer();
    expect(again?.main_answered).toBe(49);
    expect(again?.attempts).toBe(server?.attempts);
    void d;
  }, 60_000);

  it('offline the whole time, page reload mid-session, then back online: all data arrive once', async () => {
    let offline = true;
    const kv = new MemoryKV();
    const env = await setup(kv, { fail: () => offline });
    const { store, r, session, trials, factory, dbName, api } = env;
    const clock = new SimClock(120);
    const mk = (st: Store, sess = session) =>
      new TrialRunner({ store: st, clock, sleep: clock.sleep, config: studyConfig, session: sess, view: { onFrame: () => undefined, onState: () => undefined }, displaySnapshot: () => ({ device_pixel_ratio: 2, viewport_width: 1440, viewport_height: 900 }), checkDisplay: () => null });
    const r1 = mk(store);
    void r1.runBlock('main', trials);
    for (let k = 0; k < 5; k++) {
      await until(() => r1.state === 'awaiting_response');
      r1.respond('first');
      await tick();
    }
    await until(() => r1.state === 'presenting');
    await env.sync.flush(); // fails (offline)
    clock.requestFrame = () => 0; // the page "dies" mid-presentation
    // --- reload: new Store instance on the same database ---
    const store2 = await Store.open(factory, dbName, { outbox: true });
    expect((await store2.countOutbox(r.session_id)).pending).toBeGreaterThan(0);
    await store2.markRunningAttemptsInterrupted(r.session_id, 'page_unload_or_reload');
    const sess2 = (await store2.getSession(r.session_id))!;
    const clock2 = new SimClock(120);
    const r2 = new TrialRunner({ store: store2, clock: clock2, sleep: clock2.sleep, config: studyConfig, session: sess2, view: { onFrame: () => undefined, onState: () => undefined }, displaySnapshot: () => ({ device_pixel_ratio: 2, viewport_width: 1440, viewport_height: 900 }), checkDisplay: () => null });
    let done: string | null = null;
    void r2.runBlock('main', await store2.getTrials(r.session_id)).then((o) => (done = o));
    while (done === null) {
      await until(() => r2.state === 'awaiting_response' || done !== null);
      if (done !== null) break;
      r2.respond('equal');
      await tick();
    }
    offline = false;
    const sync2 = new SyncManager(store2, api, r.session_id, r.token, (fn) => setTimeout(fn, 0));
    await flushUntilEmpty(sync2, store2, r.session_id);
    const s = await sync2.verifyWithServer();
    expect(s?.main_answered).toBe(49);
    const bundle = (await kv.get<{ attempts: Record<string, { invalid_reason: string | null }> }>(`sessions/${r.session_id}`))!.data;
    expect(Object.values(bundle.attempts).filter((a) => a.invalid_reason === 'page_unload_or_reload')).toHaveLength(1);
    const local = (await store2.getTrials(r.session_id)).filter((t) => !t.is_practice);
    expect(local.filter((t) => t.trial_index <= 5).every((t) => t.response === 'first')).toBe(true);
  }, 60_000);

  it('works through the real Netlify Blobs client (local BlobsServer)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'study2-blobs-'));
    const srv = new BlobsServer({ directory: dir, token: 't', port: 0 });
    const { port } = await srv.start();
    const u = `http://localhost:${port}`;
    try {
      const kv = new BlobsKV(getStore({ name: 'study2-data', edgeURL: u, uncachedEdgeURL: u, token: 't', siteID: 'test', consistency: 'strong' }));
      const { store, r, trials, session, sync } = await setup(kv);
      const t = trials.find((x) => !x.is_practice)!;
      await store.putTrialAndSession({ ...t, response: 'second', chosen_condition: t.second_condition, trial_status: 'answered', presentation_attempt_count: 1, response_time_ms: 700, final_response_timestamp: new Date().toISOString(), responded_after_valid_presentation: true }, session);
      await flushUntilEmpty(sync, store, r.session_id);
      expect((await sync.verifyWithServer())?.answered_trial_ids).toEqual([t.trial_id]);
      expect(await kv.list('sessions/')).toEqual([`sessions/${r.session_id}`]);
    } finally {
      await srv.stop();
    }
  });
});
