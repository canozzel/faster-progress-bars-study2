// Uploads a session's outbox to the server, in order, in batches.
//   * pause()/resume(): the participant flow pauses uploads while a stimulus is being presented, so
//     no new request starts during a presentation (an upload already in flight is allowed to finish
//     in the background; the animation never waits for it).
//   * Failures (offline, server error, timeout) are retried with exponential back-off (2 s → 60 s)
//     and on the browser's "online" event. Nothing is removed locally until the server acknowledged it.
//   * The server's per-record answer is idempotent: re-sending a record already stored is "duplicate".

import type { Store } from '../data/store';
import type { Api, ServerCounts } from './api-client';

export interface SyncStatus {
  pending: number;
  rejected: number;
  inFlight: boolean;
  lastOkAt: string | null;
  lastError: string | null;
  server: ServerCounts | null;
}

const BATCH = 50;

export class SyncManager {
  private paused = false;
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private backoffMs = 0;
  private listeners = new Set<(s: SyncStatus) => void>();
  status: SyncStatus = { pending: 0, rejected: 0, inFlight: false, lastOkAt: null, lastError: null, server: null };
  private readonly onOnline = () => this.kick(0);

  constructor(
    private readonly store: Store,
    private readonly api: Api,
    readonly sessionId: string,
    private readonly token: string,
    private readonly schedule: (fn: () => void, ms: number) => ReturnType<typeof setTimeout> = (fn, ms) => setTimeout(fn, ms),
  ) {
    if (typeof window !== 'undefined') window.addEventListener('online', this.onOnline);
  }

  dispose() {
    if (typeof window !== 'undefined') window.removeEventListener('online', this.onOnline);
    if (this.timer) clearTimeout(this.timer);
  }

  onStatus(cb: (s: SyncStatus) => void): () => void {
    this.listeners.add(cb);
    cb(this.status);
    return () => this.listeners.delete(cb);
  }

  pause() {
    this.paused = true;
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.kick(0);
  }

  get isPaused() {
    return this.paused;
  }

  /** Schedule an upload attempt (no-op while paused; resume() kicks again). */
  kick(delayMs = 0) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = this.schedule(() => {
      this.timer = null;
      void this.flush();
    }, delayMs);
  }

  /** Upload everything that is pending. Resolves when the outbox is empty, paused, or a request failed. */
  flush(): Promise<void> {
    if (this.running) return this.running;
    this.running = this.doFlush().finally(() => (this.running = null));
    return this.running;
  }

  private async doFlush(): Promise<void> {
    for (;;) {
      if (this.paused) return this.refreshCounts();
      const items = await this.store.listOutbox(this.sessionId, BATCH);
      if (!items.length) {
        await this.refreshCounts();
        return;
      }
      const total = await this.store.countOutbox(this.sessionId);
      // Re-check after the awaits above: a presentation may have started meanwhile. The request is
      // started synchronously right after this check, so no new request begins during a stimulus.
      if (this.paused) return this.refreshCounts();
      this.set({ inFlight: true });
      try {
        const res = await this.api.sync(this.sessionId, this.token, items, Math.max(0, total.pending - items.length));
        await this.store.applyOutboxResults(res.results);
        this.backoffMs = 0;
        this.set({ inFlight: false, lastOkAt: new Date().toISOString(), lastError: null, server: res.server });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        await this.store.noteOutboxFailure(items.map((i) => i.key), msg).catch(() => undefined);
        this.backoffMs = Math.min(60_000, this.backoffMs ? this.backoffMs * 2 : 2000);
        this.set({ inFlight: false, lastError: msg });
        await this.refreshCounts();
        this.kick(this.backoffMs);
        return;
      }
    }
  }

  /** Ask the server what it holds for this session (used to verify before saying "saved"). */
  async verifyWithServer(): Promise<ServerCounts | null> {
    try {
      const s = await this.api.status(this.sessionId, this.token);
      this.set({ server: s, lastError: null });
      return s;
    } catch (e) {
      this.set({ lastError: e instanceof Error ? e.message : String(e) });
      return null;
    }
  }

  private async refreshCounts() {
    const c = await this.store.countOutbox(this.sessionId);
    this.set({ pending: c.pending, rejected: c.rejected });
  }

  private set(p: Partial<SyncStatus>) {
    this.status = { ...this.status, ...p };
    for (const l of this.listeners) l(this.status);
  }
}
