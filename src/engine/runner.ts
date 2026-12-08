// Trial loop for one block (practice or main). DOM-free: the UI subscribes through RunnerView and
// calls respond()/replay()/continue()/interrupt()/stop(). Tests drive it with a simulated clock.
//
// Rules enforced here:
//   * Responses are accepted only in 'awaiting_response', which is entered only after a presentation
//     attempt completed AND passed the validity checks. The state leaves 'awaiting_response'
//     synchronously on the first click, so double-clicks cannot create two responses.
//   * Any invalidated attempt (initial, replay or restart) is kept, and the full pair must be shown
//     again from the start before a response can be given.
//   * Replay repeats the same pair, same order, same parameters, and never creates a new trial.

import type { StudyConfig } from '../config';
import { conditionById } from '../core/schedule';
import type { AttemptKind, AttemptRecord, Block, EventRecord, ResponseCode, SessionRecord, TrialRecord } from '../types';
import { PairPresentation, type FrameClock, type PairFrame, type PresentationResult } from './presenter';
import { chosenCondition } from './session-factory';
import type { Store } from '../data/store';

export type RunnerState =
  | 'idle'
  | 'pre_trial'
  | 'presenting'
  | 'awaiting_response'
  | 'saving'
  | 'interrupted'
  | 'display_blocked'
  | 'block_done'
  | 'stopped'
  | 'storage_error';

export interface RunnerContext {
  block: Block;
  trial: TrialRecord | null;
  positionInBlock: number; // 1-based
  blockTotal: number;
  lastInvalidReason: string | null;
}

export interface RunnerView {
  onState(state: RunnerState, ctx: RunnerContext): void;
  onFrame(frame: PairFrame): void;
}

export interface RunnerDeps {
  store: Pick<Store, 'putAttemptAndTrial' | 'putTrialAndSession' | 'addEvent'>;
  clock: FrameClock;
  sleep: (ms: number) => Promise<void>;
  config: StudyConfig;
  session: SessionRecord;
  view: RunnerView;
  displaySnapshot: () => { device_pixel_ratio: number; viewport_width: number; viewport_height: number };
  /** null = display OK; otherwise a reason string (e.g. viewport too small). */
  checkDisplay: () => string | null;
  wallTime?: () => string;
}

type Action =
  | { type: 'response'; code: ResponseCode; at: number }
  | { type: 'replay' }
  | { type: 'continue' }
  | { type: 'stop' };

export type BlockOutcome = 'done' | 'stopped' | 'storage_error';

export class TrialRunner {
  state: RunnerState = 'idle';
  error: unknown = null;
  private ctx: RunnerContext = { block: 'main', trial: null, positionInBlock: 0, blockTotal: 0, lastInvalidReason: null };
  private waiter: { allowed: Action['type'][]; resolve: (a: Action) => void } | null = null;
  private presentation: PairPresentation | null = null;
  private stopRequested = false;
  private controlsEnabledAt = 0;
  private attemptSeq = 0;

  constructor(private readonly d: RunnerDeps) {}

  // ---- public controls (called by the UI) -------------------------------------------------

  respond(code: ResponseCode): boolean {
    if (this.state !== 'awaiting_response' || !this.waiter) {
      this.log('response_ignored', { code, state: this.state });
      return false;
    }
    const at = this.d.clock.now();
    this.setState('saving'); // synchronous lock against double clicks
    return this.dispatch({ type: 'response', code, at });
  }

  replay(): boolean {
    if (!this.d.config.session.allow_replay || this.state !== 'awaiting_response') return false;
    return this.dispatch({ type: 'replay' });
  }

  continue(): boolean {
    if (this.state !== 'interrupted' && this.state !== 'display_blocked') return false;
    return this.dispatch({ type: 'continue' });
  }

  /** External invalidating event (visibility, blur, resize, DPR change...). Only acts during a presentation. */
  interrupt(reason: string): boolean {
    if (this.presentation && this.presentation.isRunning) {
      this.presentation.abort(reason);
      return true;
    }
    return false;
  }

  stop(): void {
    this.stopRequested = true;
    if (this.presentation?.isRunning) this.presentation.abort('participant_stop');
    if (this.waiter) this.dispatch({ type: 'stop' }, true);
  }

  // ---- block loop -------------------------------------------------------------------------

  async runBlock(block: Block, trials: TrialRecord[]): Promise<BlockOutcome> {
    const ordered = trials.filter((t) => t.block === block).sort((a, b) => a.trial_index - b.trial_index);
    this.ctx = { block, trial: null, positionInBlock: 0, blockTotal: ordered.length, lastInvalidReason: null };
    try {
      for (const trial of ordered) {
        if (trial.trial_status === 'answered') continue; // resume: never redo or erase answered trials
        this.ctx = { ...this.ctx, trial, positionInBlock: trial.trial_index, lastInvalidReason: null };
        const r = await this.runTrial(trial);
        if (r === 'stopped') {
          this.setState('stopped');
          return 'stopped';
        }
      }
      this.ctx = { ...this.ctx, trial: null };
      this.setState('block_done');
      return 'done';
    } catch (e) {
      this.error = e;
      this.presentation?.abort('storage_error');
      this.setState('storage_error');
      return 'storage_error';
    }
  }

  private async runTrial(trial: TrialRecord): Promise<'answered' | 'stopped'> {
    this.setState('pre_trial');
    await this.d.sleep(this.d.config.timing.pre_trial_delay_ms);
    if (this.stopRequested) return 'stopped';

    let kind: AttemptKind = trial.presentation_attempt_count === 0 ? 'initial' : 'restart';
    for (;;) {
      if (this.error) throw this.error; // an earlier async event-log write failed
      let problem = this.d.checkDisplay();
      while (problem) {
        this.log('display_blocked', { problem }, trial);
        this.ctx.lastInvalidReason = problem;
        this.setState('display_blocked');
        const a = await this.waitFor(['continue', 'stop']);
        if (a.type === 'stop') return 'stopped';
        problem = this.d.checkDisplay();
      }

      const res = await this.present(trial, kind);
      if (this.stopRequested) return 'stopped';
      if (!res.valid) {
        this.ctx.lastInvalidReason = res.invalidReason;
        this.setState('interrupted');
        const a = await this.waitFor(['continue', 'stop']);
        if (a.type === 'stop') return 'stopped';
        kind = 'restart';
        continue;
      }

      this.controlsEnabledAt = this.d.clock.now();
      this.setState('awaiting_response');
      const a = await this.waitFor(['response', 'replay', 'stop']);
      if (a.type === 'stop') return 'stopped';
      if (a.type === 'replay') {
        kind = 'replay';
        continue;
      }
      if (a.type !== 'response') continue;

      trial.response = a.code;
      trial.chosen_condition = chosenCondition(trial, a.code);
      trial.response_time_ms = Math.round((a.at - this.controlsEnabledAt) * 10) / 10;
      trial.final_response_timestamp = this.now();
      trial.trial_status = 'answered';
      trial.responded_after_valid_presentation = true;
      await this.d.store.putTrialAndSession(trial, this.d.session);
      return 'answered';
    }
  }

  private async present(trial: TrialRecord, kind: AttemptKind): Promise<PresentationResult> {
    const cfg = this.d.config;
    const first = conditionById(cfg.conditions, trial.first_condition);
    const second = conditionById(cfg.conditions, trial.second_condition);
    const disp = this.d.displaySnapshot();
    trial.presentation_attempt_count++;
    if (kind === 'replay') trial.replay_count++;
    const attempt: AttemptRecord = {
      attempt_id: `${trial.trial_uid}/A${String(trial.presentation_attempt_count).padStart(2, '0')}-${(++this.attemptSeq).toString(36)}`,
      session_id: trial.session_id,
      participant_id: trial.participant_id,
      mode: trial.mode,
      trial_uid: trial.trial_uid,
      trial_id: trial.trial_id,
      block: trial.block,
      attempt_number: trial.presentation_attempt_count,
      attempt_kind: kind,
      attempt_status: 'running',
      is_valid: null,
      invalid_reason: null,
      flags: [],
      started_at: this.now(),
      perf_origin_ms: null,
      first_condition: first.id,
      second_condition: second.id,
      requested_bar_ms: cfg.timing.bar_duration_ms,
      inter_bar_ms: cfg.timing.inter_bar_interval_ms,
      bars: [],
      attempt_max_frame_interval_ms: null,
      ...disp,
    };
    // Persist the attempt as 'running' BEFORE the stimulus starts: if the page dies mid-presentation,
    // the record survives and is marked interrupted on resume.
    await this.d.store.putAttemptAndTrial(attempt, trial);

    const td = cfg.timing_diagnostics;
    this.presentation = new PairPresentation({
      first,
      second,
      durationMs: cfg.timing.bar_duration_ms,
      interBarMs: cfg.timing.inter_bar_interval_ms,
      originalPxPerMm: cfg.scale.original_px_per_mm,
      maxFrameIntervalMs: td.max_frame_interval_ms_invalidates,
      longFrameFactor: td.long_frame_factor,
      durationOverrunFlagMs: td.duration_overrun_flag_ms,
      invalidateOnOverrun: td.invalidate_on_duration_overrun,
      clock: this.d.clock,
      render: (f) => this.d.view.onFrame(f),
    });
    this.setState('presenting');
    const res = await this.presentation.start();
    this.presentation = null;

    attempt.attempt_status = res.status;
    attempt.is_valid = res.valid;
    attempt.invalid_reason = res.invalidReason;
    attempt.flags = res.flags;
    attempt.perf_origin_ms = res.perfOriginMs;
    attempt.bars = res.bars;
    attempt.attempt_max_frame_interval_ms = res.maxFrameIntervalMs;
    if (!res.valid) trial.interrupted_attempt_count++;
    await this.d.store.putAttemptAndTrial(attempt, trial);
    if (!res.valid) this.log('attempt_invalidated', { reason: res.invalidReason, kind }, trial, attempt.attempt_id);
    return res;
  }

  // ---- helpers ----------------------------------------------------------------------------

  private waitFor(allowed: Action['type'][]): Promise<Action> {
    if (this.stopRequested) return Promise.resolve({ type: 'stop' });
    return new Promise((resolve) => (this.waiter = { allowed, resolve }));
  }

  private dispatch(a: Action, force = false): boolean {
    const w = this.waiter;
    if (!w || (!force && !w.allowed.includes(a.type))) return false;
    this.waiter = null;
    w.resolve(a);
    return true;
  }

  private setState(s: RunnerState) {
    this.state = s;
    this.d.view.onState(s, this.ctx);
  }

  private now(): string {
    return this.d.wallTime ? this.d.wallTime() : new Date().toISOString();
  }

  private log(type: string, detail: Record<string, unknown>, trial: TrialRecord | null = this.ctx.trial, attemptId: string | null = null) {
    const e: EventRecord = {
      session_id: this.d.session.session_id,
      trial_uid: trial?.trial_uid ?? null,
      attempt_id: attemptId,
      type,
      wall_time: this.now(),
      perf_ms: this.d.clock.now(),
      detail,
    };
    // Event logging is best-effort and must not block the trial loop; failures surface as storage errors.
    this.d.store.addEvent(e).catch((err) => {
      this.error = err;
      this.setState('storage_error');
    });
  }
}
