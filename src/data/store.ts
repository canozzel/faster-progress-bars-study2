// IndexedDB persistence in the participant's browser. Every write is awaited until its transaction
// commits ("strict" durability where supported).
//
// Remote sessions: this local database is a recovery copy and an OUTBOX, not the central record.
// Each local write also puts the changed record into the 'outbox' store in the SAME transaction,
// so a record can never be saved locally without being queued for upload. The sync manager
// (src/sync/sync-manager.ts) uploads the outbox and deletes items only after the server acknowledged them.

import type { AttemptRecord, EventRecord, SessionBundle, SessionRecord, TrialRecord } from '../types';

export const DB_NAME = 'harrison2010-study2';
export const DB_VERSION = 2;

type StoreName = 'sessions' | 'trials' | 'attempts' | 'events' | 'meta' | 'outbox';

export type OutboxKind = 'session' | 'trial' | 'attempt' | 'event';
export interface OutboxItem {
  key: string; // `${kind}:${record id}` — a newer copy of the same record replaces an unsent older one
  kind: OutboxKind;
  session_id: string;
  rev: number; // increases with every enqueue; an ack only removes the exact revision it refers to
  data: unknown;
  created_at: string;
  state: 'pending' | 'rejected';
  tries: number;
  last_error: string | null;
}

let revCounter = 0;
const nextRev = () => Date.now() * 1000 + (revCounter = (revCounter + 1) % 1000);

export const newUid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

export class Store {
  private constructor(private readonly db: IDBDatabase, private readonly outboxEnabled: boolean) {}

  static open(factory: IDBFactory = indexedDB, name = DB_NAME, opts: { outbox?: boolean } = {}): Promise<Store> {
    return new Promise((resolve, reject) => {
      const req = factory.open(name, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = req.result;
        if (ev.oldVersion < 1) {
          const sessions = db.createObjectStore('sessions', { keyPath: 'session_id' });
          sessions.createIndex('mode', 'mode');
          db.createObjectStore('trials', { keyPath: 'trial_uid' }).createIndex('session_id', 'session_id');
          db.createObjectStore('attempts', { keyPath: 'attempt_id' }).createIndex('session_id', 'session_id');
          db.createObjectStore('events', { keyPath: 'event_id', autoIncrement: true }).createIndex('session_id', 'session_id');
          db.createObjectStore('meta', { keyPath: 'key' });
        }
        if (ev.oldVersion < 2) db.createObjectStore('outbox', { keyPath: 'key' }).createIndex('session_id', 'session_id');
      };
      req.onsuccess = () => resolve(new Store(req.result, !!opts.outbox));
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('IndexedDB open blocked (another tab holds an older version)'));
    });
  }

  private run<T>(stores: StoreName[], mode: IDBTransactionMode, body: (tx: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let tx: IDBTransaction;
      try {
        tx = this.db.transaction(stores, mode, { durability: 'strict' } as IDBTransactionOptions);
      } catch (e) {
        reject(e);
        return;
      }
      let result: T;
      const req = body(tx);
      if (req) req.onsuccess = () => (result = req.result);
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction error'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
    });
  }

  private stores(base: StoreName[]): StoreName[] {
    return this.outboxEnabled ? [...base, 'outbox'] : base;
  }

  private enqueue(tx: IDBTransaction, kind: OutboxKind, id: string, sessionId: string, data: unknown) {
    if (!this.outboxEnabled) return;
    const item: OutboxItem = { key: `${kind}:${id}`, kind, session_id: sessionId, rev: nextRev(), data, created_at: new Date().toISOString(), state: 'pending', tries: 0, last_error: null };
    tx.objectStore('outbox').put(item);
  }

  /** Session record and its complete schedule (all trial rows) are written in one transaction. */
  createSession(session: SessionRecord, trials: TrialRecord[]): Promise<void> {
    return this.run(this.stores(['sessions', 'trials']), 'readwrite', (tx) => {
      tx.objectStore('sessions').add(session);
      const ts = tx.objectStore('trials');
      for (const t of trials) ts.add(t);
      this.enqueue(tx, 'session', session.session_id, session.session_id, session);
    });
  }

  putSession(s: SessionRecord): Promise<void> {
    return this.run(this.stores(['sessions']), 'readwrite', (tx) => {
      tx.objectStore('sessions').put(s);
      this.enqueue(tx, 'session', s.session_id, s.session_id, s);
    });
  }
  getSession(id: string): Promise<SessionRecord | undefined> {
    return this.run(['sessions'], 'readonly', (tx) => tx.objectStore('sessions').get(id));
  }
  listSessions(): Promise<SessionRecord[]> {
    return this.run(['sessions'], 'readonly', (tx) => tx.objectStore('sessions').getAll());
  }

  putTrial(t: TrialRecord): Promise<void> {
    return this.run(this.stores(['trials']), 'readwrite', (tx) => {
      tx.objectStore('trials').put(t);
      this.enqueue(tx, 'trial', t.trial_id, t.session_id, t);
    });
  }
  /** Writes a trial and its session in one transaction (used when a response is saved). */
  putTrialAndSession(t: TrialRecord, s: SessionRecord): Promise<void> {
    return this.run(this.stores(['trials', 'sessions']), 'readwrite', (tx) => {
      tx.objectStore('trials').put(t);
      tx.objectStore('sessions').put(s);
      this.enqueue(tx, 'trial', t.trial_id, t.session_id, t);
    });
  }
  putAttemptAndTrial(a: AttemptRecord, t: TrialRecord): Promise<void> {
    return this.run(this.stores(['attempts', 'trials']), 'readwrite', (tx) => {
      tx.objectStore('attempts').put(a);
      tx.objectStore('trials').put(t);
      this.enqueue(tx, 'attempt', a.attempt_id, a.session_id, a);
      this.enqueue(tx, 'trial', t.trial_id, t.session_id, t);
    });
  }

  private bySession<T>(store: StoreName, sid: string): Promise<T[]> {
    return this.run([store], 'readonly', (tx) => tx.objectStore(store).index('session_id').getAll(sid) as IDBRequest<T[]>);
  }
  getTrials(sid: string): Promise<TrialRecord[]> {
    return this.bySession<TrialRecord>('trials', sid);
  }
  getAttempts(sid: string): Promise<AttemptRecord[]> {
    return this.bySession<AttemptRecord>('attempts', sid);
  }
  getEvents(sid: string): Promise<EventRecord[]> {
    return this.bySession<EventRecord>('events', sid);
  }

  addEvent(e: EventRecord): Promise<void> {
    if (!e.event_uid) e.event_uid = newUid();
    return this.run(this.stores(['events']), 'readwrite', (tx) => {
      tx.objectStore('events').add(e);
      this.enqueue(tx, 'event', e.event_uid as string, e.session_id, e);
    });
  }

  // ---- outbox ---------------------------------------------------------------------------------

  async listOutbox(sessionId: string, limit = 50, state: OutboxItem['state'] = 'pending'): Promise<OutboxItem[]> {
    const all = await this.run<OutboxItem[]>(['outbox'], 'readonly', (tx) => tx.objectStore('outbox').index('session_id').getAll(sessionId) as IDBRequest<OutboxItem[]>);
    return all.filter((i) => i.state === state).sort((a, b) => a.rev - b.rev).slice(0, limit);
  }

  async countOutbox(sessionId: string): Promise<{ pending: number; rejected: number }> {
    const all = await this.run<OutboxItem[]>(['outbox'], 'readonly', (tx) => tx.objectStore('outbox').index('session_id').getAll(sessionId) as IDBRequest<OutboxItem[]>);
    return { pending: all.filter((i) => i.state === 'pending').length, rejected: all.filter((i) => i.state === 'rejected').length };
  }

  /** Sessions that still have unsent items (used to resume background upload after a reload). */
  async outboxSessions(): Promise<string[]> {
    const all = await this.run<OutboxItem[]>(['outbox'], 'readonly', (tx) => tx.objectStore('outbox').getAll() as IDBRequest<OutboxItem[]>);
    return [...new Set(all.filter((i) => i.state === 'pending').map((i) => i.session_id))];
  }

  /**
   * Apply server acknowledgements: acknowledged revisions are deleted (a newer revision queued in
   * the meantime is kept); rejected ones are marked so they are not retried in a loop; failures
   * increment the try counter.
   */
  applyOutboxResults(results: { key: string; rev: number; status: string; reason?: string }[]): Promise<void> {
    return this.run(['outbox'], 'readwrite', (tx) => {
      const os = tx.objectStore('outbox');
      for (const r of results) {
        const req = os.get(r.key);
        req.onsuccess = () => {
          const item = req.result as OutboxItem | undefined;
          if (!item || item.rev !== r.rev) return;
          if (r.status === 'stored' || r.status === 'duplicate' || r.status === 'conflict') os.delete(r.key);
          else if (r.status === 'rejected') os.put({ ...item, state: 'rejected', last_error: r.reason ?? 'rejected' });
        };
      }
    });
  }

  noteOutboxFailure(keys: string[], error: string): Promise<void> {
    return this.run(['outbox'], 'readwrite', (tx) => {
      const os = tx.objectStore('outbox');
      for (const k of keys) {
        const req = os.get(k);
        req.onsuccess = () => req.result && os.put({ ...(req.result as OutboxItem), tries: (req.result as OutboxItem).tries + 1, last_error: error });
      }
    });
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    const row = await this.run<{ key: string; value: T } | undefined>(['meta'], 'readonly', (tx) => tx.objectStore('meta').get(key));
    return row?.value;
  }
  putMeta(key: string, value: unknown): Promise<void> {
    return this.run(['meta'], 'readwrite', (tx) => void tx.objectStore('meta').put({ key, value }));
  }
  deleteMeta(key: string): Promise<void> {
    return this.run(['meta'], 'readwrite', (tx) => void tx.objectStore('meta').delete(key));
  }

  async getBundle(sid: string): Promise<SessionBundle> {
    const session = await this.getSession(sid);
    if (!session) throw new Error(`No session ${sid}`);
    const [trials, attempts, events] = await Promise.all([this.getTrials(sid), this.getAttempts(sid), this.getEvents(sid)]);
    trials.sort((a, b) => (a.block === b.block ? a.trial_index - b.trial_index : a.block === 'practice' ? -1 : 1));
    attempts.sort((a, b) => a.started_at.localeCompare(b.started_at) || a.attempt_id.localeCompare(b.attempt_id));
    events.sort((a, b) => (a.event_id ?? 0) - (b.event_id ?? 0));
    return { session, trials, attempts, events };
  }

  /**
   * After a reload/crash, any attempt still marked 'running' was cut short. Mark it interrupted
   * (and count it on its trial) so it can never be mistaken for a valid presentation.
   */
  async markRunningAttemptsInterrupted(sid: string, reason: string): Promise<number> {
    const attempts = (await this.getAttempts(sid)).filter((a) => a.attempt_status === 'running');
    if (!attempts.length) return 0;
    const trials = await this.getTrials(sid);
    await this.run(this.stores(['attempts', 'trials']), 'readwrite', (tx) => {
      for (const a of attempts) {
        a.attempt_status = 'interrupted';
        a.is_valid = false;
        a.invalid_reason = reason;
        tx.objectStore('attempts').put(a);
        this.enqueue(tx, 'attempt', a.attempt_id, a.session_id, a);
        const t = trials.find((x) => x.trial_uid === a.trial_uid);
        if (t) {
          t.interrupted_attempt_count++;
          tx.objectStore('trials').put(t);
          this.enqueue(tx, 'trial', t.trial_id, t.session_id, t);
        }
      }
    });
    return attempts.length;
  }

  async deleteSession(sid: string): Promise<void> {
    const [trials, attempts, events] = await Promise.all([this.getTrials(sid), this.getAttempts(sid), this.getEvents(sid)]);
    await this.run(['sessions', 'trials', 'attempts', 'events'], 'readwrite', (tx) => {
      tx.objectStore('sessions').delete(sid);
      trials.forEach((t) => tx.objectStore('trials').delete(t.trial_uid));
      attempts.forEach((a) => tx.objectStore('attempts').delete(a.attempt_id));
      events.forEach((e) => e.event_id !== undefined && tx.objectStore('events').delete(e.event_id));
    });
  }
}
