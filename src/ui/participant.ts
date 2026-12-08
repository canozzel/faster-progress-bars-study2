// Participant-facing flow.
// IN-PERSON (current, see study-config "administration"): the researcher confirms paper consent on
//   the lab screen (lab.ts) → session created locally with the laptop's calibration → instructions →
//   practice → main → debrief → end screen; no server, data stay on the laptop until exported.
// REMOTE (version 2, no longer used for data collection): landing → information & consent → server
//   session → device & environment check → screen calibration → instructions → practice → main →
//   debrief → completion with verified save status.
// No condition names, hypotheses, timing cues or results are ever shown here.
//
// Data path: every local write (IndexedDB) also queues the record in an outbox; the SyncManager
// uploads it to the central server between presentations and removes it only once the server
// acknowledged it. "Saved" is only shown after the server confirms what it holds.

import { APP_VERSION, materials as M, studyConfig as cfg } from '../config';
import { computeScale, fitCheck } from '../core/geometry';
import { TrialRunner, type RunnerContext, type RunnerState } from '../engine/runner';
import { buildSession, newParticipantId } from '../engine/session-factory';
import type { CalibrationProfile, Declarations, EventRecord, Mode, SessionRecord, SessionStatus, Stage, TrialRecord } from '../types';
import { api, ApiError } from '../sync/api-client';
import { ACTIVE_REMOTE_KEY, localSessionFromStart, REMOTE_SESSIONS_KEY, type RemoteSessionRef } from '../sync/remote-session';
import { SyncManager, type SyncStatus } from '../sync/sync-manager';
import { displaySnapshot, type AppContext } from './app-context';
import { browserClock, DisplayWatcher, displayInfo, estimateRefreshHz, sleep, type WatchEvent } from './display';
import { h, mount, richText } from './dom';
import { plausible, profileBase, runCardCalibration, technicalDeviceCheck } from './remote-checks';
import { StimulusPanel } from './stimulus-panel';

const INVALIDATING: Record<string, boolean> = {
  visibility_hidden: cfg.timing_diagnostics.invalidate_on_visibility_hidden,
  window_blur: cfg.timing_diagnostics.invalidate_on_window_blur,
  resize: cfg.timing_diagnostics.invalidate_on_resize,
  fullscreen_change: cfg.timing_diagnostics.invalidate_on_resize,
  dpr_change: cfg.timing_diagnostics.invalidate_on_dpr_change,
  pagehide: true,
};

const TERMINAL: SessionStatus[] = ['completed', 'stopped_by_participant', 'declined_consent', 'ineligible_device', 'terminated_by_researcher'];

export interface ParticipantParams {
  mode: Mode;
  participantId: string | null;
  forceNew: boolean;
  /** In-person session on the researchers' laptop: no server, paper consent, laptop calibration. */
  inPerson?: InPersonSession;
}

export interface InPersonSession {
  calibration: CalibrationProfile;
  /** Continue an interrupted session instead of creating a new one. */
  resumeSessionId?: string;
  /** Called when the researcher returns to the lab home screen. */
  onFinished: () => void;
}

export class ParticipantFlow {
  private session!: SessionRecord;
  private trials: TrialRecord[] = [];
  private runner: TrialRunner | null = null;
  private watcher: DisplayWatcher | null = null;
  private sync: SyncManager | null = null;
  private storageFailed = false;

  constructor(private readonly ctx: AppContext, private readonly params: ParticipantParams) {}

  get isActive(): boolean {
    return !!this.session && this.session.session_status === 'in_progress' && !this.storageFailed;
  }

  // ---- entry ---------------------------------------------------------------------------------

  async start() {
    document.body.classList.add('participant-mode');
    window.addEventListener('beforeunload', this.beforeUnload);
    if (this.params.inPerson) return this.startInPerson(this.params.inPerson);
    const ref = await this.ctx.store.getMeta<RemoteSessionRef>(ACTIVE_REMOTE_KEY);
    const existing = ref ? await this.ctx.store.getSession(ref.session_id) : undefined;
    const resuming = !!(ref && existing && !this.params.forceNew && existing.mode === this.params.mode);
    // The session shown on screen is uploaded only by its own (pausable) SyncManager in attach();
    // a second, unpausable uploader for it would send requests during presentations.
    await this.resumeBackgroundUploads(resuming ? ref!.session_id : null);
    if (resuming && ref && existing) {
      await this.attach(existing, ref);
      if (existing.session_status === 'in_progress') return this.showWelcomeBack();
      return this.showEnd(existing.session_status === 'completed' ? M.already_completed_message : this.endMessage(existing.session_status));
    }
    return this.showLanding();
  }

  // ---- in-person sessions (researchers' laptop, no server) ----------------------------------------

  private async startInPerson(lab: InPersonSession) {
    if (lab.resumeSessionId) {
      const s = await this.ctx.store.getSession(lab.resumeSessionId);
      if (!s) return lab.onFinished();
      this.session = s;
      this.trials = await this.ctx.store.getTrials(s.session_id);
      return this.showWelcomeBack();
    }
    const scale = computeScale(cfg.scale, lab.calibration, displaySnapshot());
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    const { session, trials } = buildSession({
      participant_id: this.params.participantId ?? newParticipantId(),
      mode: this.params.mode,
      seed,
      conditions: cfg.conditions,
      practice_count: cfg.practice.trial_count,
      app_version: APP_VERSION,
      config_version: cfg.config_version,
      config_hash: this.ctx.configHash,
      materials_version: M.materials_version,
      materials_status: M.status,
      display: displayInfo(this.ctx.estRefreshHz ?? (await estimateRefreshHz(800))),
      calibration: lab.calibration,
      scale,
      // Written consent is confirmed by the researcher on the lab screen before a session can start.
      affirmations: { arrangements_in_place: M.status === 'FINAL', materials_approved: M.status === 'FINAL' },
      flags: ['in_person'],
    });
    session.stage = 'instructions';
    await this.ctx.store.createSession(session, trials);
    this.session = session;
    this.trials = trials;
    this.log('written_consent_confirmed_by_researcher', { materials_version: M.materials_version, administration: 'in_person' });
    this.log('calibration_applied', { method: lab.calibration.method, css_px_per_mm: lab.calibration.css_px_per_mm, calibrated_at: lab.calibration.created_at, css_px_per_opx: scale.css_px_per_opx });
    return this.checkFit();
  }

  /** In-person end screen: no upload status; the researcher returns to the lab screen. */
  private showLabEnd(message: string) {
    this.watcher?.detach();
    this.watcher = null;
    window.removeEventListener('beforeunload', this.beforeUnload);
    void document.exitFullscreen?.().catch(() => undefined);
    const back = h('button', { type: 'button', class: 'subtle lab-back', onclick: () => this.params.inPerson?.onFinished() }, M.labels.lab_back);
    mount(this.ctx.root, h('main', { class: 'text-screen' }, h('p', { class: 'lead' }, message), h('div', { class: 'end-row' }, back)));
  }

  /** Upload anything left in the outbox from OTHER (earlier) sessions in this browser. */
  private async resumeBackgroundUploads(skipSessionId: string | null) {
    const refs = (await this.ctx.store.getMeta<Record<string, RemoteSessionRef>>(REMOTE_SESSIONS_KEY)) ?? {};
    for (const sid of await this.ctx.store.outboxSessions()) {
      if (sid === skipSessionId) continue;
      const r = refs[sid];
      if (r) new SyncManager(this.ctx.store, api, sid, r.token).kick(0);
    }
  }

  private async attach(s: SessionRecord, ref: RemoteSessionRef) {
    this.session = s;
    this.trials = await this.ctx.store.getTrials(s.session_id);
    this.sync = new SyncManager(this.ctx.store, api, s.session_id, ref.token);
    this.sync.kick(0);
  }

  private showLanding() {
    const dc = technicalDeviceCheck();
    if (!dc.eligible) return this.showEnd(M.device_unsuitable_message, false);
    mount(this.ctx.root, h('main', { class: 'text-screen' }, h('p', {}, 'Loading…')));
    api
      .studyStatus(this.params.mode)
      .then((s) => (s.open ? this.showConsent() : this.showEnd(M.link_closed_message, false)))
      .catch(() => this.showRetry(M.save_status.error_start, () => this.showLanding()));
  }

  // ---- consent → server session ----------------------------------------------------------------

  private draftBanner() {
    return M.status !== 'FINAL' ? h('p', { class: 'draft-banner' }, 'Draft participant materials (pilot/demo use only)') : null;
  }

  private showConsent() {
    const boxes = M.consent_statements.map((s, i) => h('label', { class: 'check' }, h('input', { type: 'checkbox', id: `c${i}` }), ' ', s));
    const agree = h('button', { class: 'primary', type: 'button', disabled: true }, M.consent_button);
    const msg = h('p', { class: 'err', role: 'alert' });
    const update = () => (agree.disabled = !boxes.every((b) => (b.querySelector('input') as HTMLInputElement).checked));
    boxes.forEach((b) => b.addEventListener('change', update));
    agree.addEventListener('click', async () => {
      agree.disabled = true;
      msg.textContent = '';
      try {
        await this.createSession();
      } catch (e) {
        agree.disabled = false;
        msg.textContent = e instanceof ApiError && e.code === 'study_link_closed' ? M.link_closed_message : M.save_status.error_start;
      }
    });
    const decline = h('button', { type: 'button', onclick: () => this.showEnd(M.declined_message, false) }, M.decline_button);
    // participants can keep a copy of the information sheet and consent statements (browser print / save as PDF)
    const printBtn = () => h('button', { type: 'button', class: 'no-print', onclick: () => window.print() }, M.print_copy);
    mount(this.ctx.root, h('main', { class: 'text-screen' }, this.draftBanner(), h('h1', {}, 'Participant information'), h('div', { class: 'row no-print' }, printBtn()), ...richText(M.participant_information), h('h2', {}, 'Consent'), ...boxes, h('div', { class: 'row no-print' }, agree, decline, printBtn()), msg));
  }

  /** Consent given: the server creates the session (ID, seed, schedule) and returns a session token. */
  private async createSession() {
    const r = await api.start(this.params.mode, this.params.participantId);
    const { session, trials } = localSessionFromStart(r, displayInfo(this.ctx.estRefreshHz));
    await this.ctx.store.createSession(session, trials);
    const ref: RemoteSessionRef = { session_id: r.session_id, token: r.token, mode: r.mode, started_at: r.started_at };
    const refs = (await this.ctx.store.getMeta<Record<string, RemoteSessionRef>>(REMOTE_SESSIONS_KEY)) ?? {};
    await this.ctx.store.putMeta(REMOTE_SESSIONS_KEY, { ...refs, [r.session_id]: ref });
    await this.ctx.store.putMeta(ACTIVE_REMOTE_KEY, ref);
    await this.attach(session, ref);
    this.log('consent_given', { statements: M.consent_statements.length, materials_version: M.materials_version });
    await this.goto('device_check');
  }

  // ---- stage routing ----------------------------------------------------------------------------

  private async setStage(stage: Stage) {
    this.session.stage = stage;
    await this.save();
    await this.goto(stage);
  }

  private async goto(stage: Stage) {
    if (this.storageFailed) return;
    if (!this.watcher && ['instructions', 'practice', 'practice_done', 'main'].includes(stage)) {
      this.watcher = new DisplayWatcher((t, d) => this.onWatch(t, d));
      this.watcher.attach();
    }
    switch (stage) {
      case 'consent':
      case 'device_check':
        return this.showDeviceCheck();
      case 'calibration':
        return this.showCalibrationChoice();
      case 'instructions':
        return this.showInstructions();
      case 'practice':
        return this.runBlock('practice');
      case 'practice_done':
        return this.showText([M.main_intro], M.labels.start_main, () => this.setStage('main'));
      case 'main':
        return this.runBlock('main');
      case 'debrief':
        return this.showText(this.debriefText(), M.labels.continue, () => this.setStage('complete'), 'Debrief');
      case 'complete':
        return this.showEnd(M.completion_message);
      case 'stopped':
        return this.showEnd(this.endMessage(this.session.session_status));
    }
  }

  private debriefText() {
    return M.debrief.map((p) => p.replace('{participant_id}', this.session.participant_id));
  }

  private endMessage(status: SessionStatus) {
    if (status === 'ineligible_device') return this.withCodeNote(M.ineligible_message);
    if (status === 'declined_consent') return M.declined_message;
    return M.stopped_message;
  }

  // ---- device & environment check ---------------------------------------------------------------

  private showDeviceCheck() {
    const dc = technicalDeviceCheck();
    this.session.device_check = dc;
    if (!dc.eligible) {
      this.log('device_ineligible', { reasons: dc.reasons });
      return this.endSession('ineligible_device');
    }
    const boxes = M.environment_checklist.map((s, i) => h('label', { class: 'check' }, h('input', { type: 'checkbox', id: `env${i}` }), ' ', s));
    const next = h('button', { class: 'primary', type: 'button', disabled: true }, M.labels.agree_continue);
    const checked = () => boxes.map((b) => (b.querySelector('input') as HTMLInputElement).checked);
    boxes.forEach((b) => b.addEventListener('change', () => (next.disabled = !checked().every(Boolean))));
    next.addEventListener('click', async () => {
      next.disabled = true;
      const [q, apps, zoom, same, tabs] = checked();
      const decl: Declarations = { quiet_environment: q, other_apps_closed: apps, zoom_100: zoom, same_device: same, no_tab_switching: tabs, declared_at: new Date().toISOString() };
      this.session.declarations = decl;
      await this.setStage('calibration');
    });
    mount(this.ctx.root, h('main', { class: 'text-screen' }, this.draftBanner(), h('h1', {}, 'Prepare your computer'), h('p', {}, M.environment_intro), ...boxes, h('div', { class: 'row' }, next), this.stopLink()));
  }

  // ---- calibration ------------------------------------------------------------------------------

  private showCalibrationChoice(note?: string) {
    const R = cfg.remote;
    const area = h('div', {});
    const card = h('button', { class: 'primary', type: 'button' }, M.labels.card_method);
    const ruler = h('button', { type: 'button' }, M.labels.ruler_method);
    const skip = h('button', { type: 'button', class: 'subtle' }, M.labels.skip_calibration);
    card.addEventListener('click', async () => {
      area.replaceChildren(h('p', {}, M.card_instructions.replace('{n}', String(R.card_repeats))));
      const holder = h('div', {});
      area.append(holder);
      const prof = await runCardCalibration(holder, () => {
        this.log('calibration_inconsistent', {});
        area.firstElementChild!.textContent = M.calibration_inconsistent;
      });
      if (!prof) return this.showCalibrationChoice(M.calibration_inconsistent);
      if (!plausible(prof.css_px_per_mm)) return this.showCalibrationChoice(M.calibration_implausible);
      await this.applyCalibration(prof);
    });
    ruler.addEventListener('click', () => {
      const input = h('input', { inputmode: 'decimal', id: 'mm', 'aria-label': 'Length in millimetres' });
      const ok = h('button', { class: 'primary', type: 'button' }, M.labels.agree_continue);
      ok.addEventListener('click', async () => {
        const mm = Number(input.value.replace(',', '.'));
        const ppm = R.ruler_reference_css_px / mm;
        if (!(mm > 0) || !plausible(ppm)) return this.showCalibrationChoice(M.calibration_implausible);
        await this.applyCalibration({ method: 'ruler', reference_css_px: R.ruler_reference_css_px, measured_mm: mm, css_px_per_mm: ppm, repeats: [ppm], uncertainty_rel: null, adjust_step_css_px: 1, ...profileBase() });
      });
      area.replaceChildren(h('p', {}, M.ruler_instructions), h('div', { class: 'cal-ruler', style: `width:${R.ruler_reference_css_px}px` }), h('div', { class: 'row' }, h('label', { for: 'mm' }, 'Length (mm):'), input, ok));
      input.focus();
    });
    skip.addEventListener('click', async () => {
      if (!R.allow_skip_calibration) {
        this.log('calibration_not_possible', {});
        return this.endSession('ineligible_device', M.calibration_required_message);
      }
      await this.applyCalibration({ method: 'skipped', reference_css_px: 0, measured_mm: 0, css_px_per_mm: 0, repeats: [], uncertainty_rel: null, ...profileBase() });
    });
    mount(this.ctx.root, h('main', { class: 'text-screen' }, this.draftBanner(), h('h1', {}, 'Screen size'), h('p', {}, M.calibration_intro), note ? h('p', { class: 'err', role: 'alert' }, note) : null, h('div', { class: 'row' }, card, ruler, skip), area, this.stopLink()));
  }

  private async applyCalibration(prof: CalibrationProfile) {
    const calibrated = prof.method !== 'skipped';
    const scale = computeScale(cfg.scale, calibrated ? prof : null, displaySnapshot());
    this.session.calibration = prof;
    this.session.scale = scale;
    this.session.display = displayInfo(this.ctx.estRefreshHz ?? (await estimateRefreshHz(800)));
    if (!calibrated && !this.session.flags.includes('calibration_skipped')) this.session.flags.push('calibration_skipped');
    this.log('calibration_saved', { method: prof.method, css_px_per_mm: prof.css_px_per_mm, uncertainty_rel: prof.uncertainty_rel ?? null, css_px_per_opx: scale.css_px_per_opx });
    await this.save();
    return this.checkFit();
  }

  /** The stimulus is never shrunk: if it does not fit, the participant must enlarge the window. */
  private checkFit() {
    const g = cfg.geometry_opx;
    const fit = fitCheck(g.panel_width, g.panel_height, this.session.scale.css_px_per_opx, window.innerWidth, window.innerHeight);
    if (fit.fits) return this.setStage('instructions');
    this.log('screen_too_small', { ...fit });
    const fs = h('button', { type: 'button', onclick: () => document.documentElement.requestFullscreen?.().catch(() => undefined) }, M.labels.enter_fullscreen);
    const again = h('button', { class: 'primary', type: 'button', onclick: () => this.checkFit() }, M.labels.check_again);
    const cannot = h('button', { type: 'button', class: 'subtle', onclick: () => this.endSession('ineligible_device') }, M.labels.cannot_continue);
    mount(this.ctx.root, h('main', { class: 'text-screen' }, h('h1', {}, 'Window size'), h('p', {}, M.screen_too_small_message), h('div', { class: 'row' }, fs, again, cannot)));
  }

  // ---- text screens -----------------------------------------------------------------------------

  private showInstructions() {
    const hasPractice = cfg.practice.trial_count > 0;
    const next = hasPractice ? 'practice' : 'practice_done';
    this.showText([...M.instructions, hasPractice ? M.practice_intro : ''].filter(Boolean), hasPractice ? M.labels.start_practice : M.labels.continue, () => this.enterFullscreen().then(() => this.setStage(next)), 'Instructions');
  }

  private async enterFullscreen() {
    if (cfg.session.fullscreen_on_start && !document.fullscreenElement) {
      await document.documentElement.requestFullscreen?.().catch(() => undefined);
      await sleep(300); // let the viewport settle before the first trial
    }
  }

  private showText(paragraphs: string[], button: string, onNext: () => void, title?: string) {
    const btn = h('button', { class: 'primary', type: 'button', autofocus: true }, button);
    btn.addEventListener('click', () => {
      btn.disabled = true;
      onNext();
    });
    mount(this.ctx.root, h('main', { class: 'text-screen' }, this.draftBanner(), title ? h('h1', {}, title) : null, ...richText(paragraphs), h('div', { class: 'row' }, btn), this.isActive ? this.stopLink() : null));
  }

  private showRetry(message: string, retry: () => void) {
    mount(this.ctx.root, h('main', { class: 'text-screen' }, h('p', { class: 'lead' }, message), h('div', { class: 'row' }, h('button', { class: 'primary', type: 'button', onclick: retry }, M.labels.retry))));
  }

  private showWelcomeBack() {
    this.showText([M.welcome_back_message], M.labels.resume, async () => {
      const n = await this.ctx.store.markRunningAttemptsInterrupted(this.session.session_id, 'page_unload_or_reload');
      this.session.resume_count++;
      this.log('session_resumed', { interrupted_attempts_marked: n, stage: this.session.stage });
      await this.save();
      this.trials = await this.ctx.store.getTrials(this.session.session_id);
      if (['practice', 'practice_done', 'main'].includes(this.session.stage)) await this.enterFullscreen();
      await this.goto(this.session.stage);
    });
  }

  /**
   * Final screen. With a session attached, it shows the save status and only says "saved" after the
   * server confirmed it holds every answered trial and nothing is left in the outbox.
   */
  private showEnd(message: string, withSaveStatus = true) {
    if (this.params.inPerson) return this.showLabEnd(message);
    this.watcher?.detach();
    this.watcher = null;
    const status = h('p', { class: 'save-status', role: 'status', 'aria-live': 'polite' });
    const retry = h('button', { type: 'button', hidden: true }, M.labels.retry);
    mount(this.ctx.root, h('main', { class: 'text-screen' }, h('p', { class: 'lead' }, message), withSaveStatus && this.sync ? h('div', {}, status, retry) : null));
    if (!withSaveStatus || !this.sync) return;
    const sync = this.sync;
    const check = async () => {
      retry.hidden = true;
      status.dataset.state = 'saving';
      status.textContent = M.save_status.saving;
      await sync.flush();
      const local = await this.ctx.store.getTrials(this.session.session_id);
      const counts = await this.ctx.store.countOutbox(this.session.session_id);
      const server = counts.pending === 0 ? await sync.verifyWithServer() : null;
      const answered = local.filter((t) => t.trial_status === 'answered').map((t) => t.trial_id).sort();
      const confirmed = !!server && counts.pending === 0 && answered.every((id) => server.answered_trial_ids.includes(id));
      if (counts.rejected > 0) {
        status.dataset.state = 'rejected';
        status.textContent = M.save_status.rejected;
      } else if (confirmed) {
        status.dataset.state = 'saved';
        status.textContent = M.save_status.saved;
        return;
      } else {
        status.dataset.state = 'pending';
        status.textContent = M.save_status.pending;
      }
      retry.hidden = false;
    };
    retry.addEventListener('click', () => void check());
    const unsub = sync.onStatus((s: SyncStatus) => {
      if (status.dataset.state === 'pending' && s.pending === 0 && !s.inFlight) {
        unsub();
        void check();
      }
    });
    void check();
  }

  private stopLink() {
    return h('button', { type: 'button', class: 'stop-link', onclick: () => this.requestStop() }, M.labels.stop);
  }

  // ---- experiment block (unchanged trial logic) -------------------------------------------------

  private async runBlock(block: 'practice' | 'main') {
    const s = this.session.scale.css_px_per_opx;
    const panel = new StimulusPanel(cfg, M, {
      onResponse: (c) => this.runner?.respond(c),
      onReplay: () => this.runner?.replay(),
    });
    panel.setScale(s, window.devicePixelRatio);
    panel.reset();
    const counter = h('div', { class: 'trial-counter', 'aria-live': 'polite' });
    const overlayMsg = h('p', {});
    const overlayBtn = h('button', { class: 'primary', type: 'button', onclick: () => this.runner?.continue() }, M.labels.continue);
    const overlay = h('div', { class: 'stim-overlay', hidden: true }, overlayMsg, overlayBtn);
    const wrap = h('div', { class: 'stim-wrap' }, panel.el, overlay);
    mount(this.ctx.root, h('main', { class: 'experiment-screen' }, h('div', { class: 'exp-top' }, counter), wrap, h('div', { class: 'exp-bottom' }, this.stopLink())));

    const total = this.trials.filter((t) => t.block === block).length;
    const runner = new TrialRunner({
      store: this.ctx.store,
      clock: browserClock,
      sleep,
      config: cfg,
      session: this.session,
      displaySnapshot: () => ({ device_pixel_ratio: window.devicePixelRatio, viewport_width: window.innerWidth, viewport_height: window.innerHeight }),
      checkDisplay: () => this.displayProblem(),
      view: {
        onFrame: (f) => panel.render(f),
        onState: (state: RunnerState, rc: RunnerContext) => {
          // No upload may start while a stimulus is on screen.
          if (state === 'presenting') this.sync?.pause();
          else this.sync?.resume();
          const label = block === 'practice' ? M.labels.practice_counter : M.labels.trial_counter;
          counter.textContent = rc.trial ? label.replace('{n}', String(rc.positionInBlock)).replace('{total}', String(total)) : '';
          counter.style.visibility = state === 'presenting' && cfg.appearance.hide_trial_counter_during_presentation ? 'hidden' : 'visible';
          panel.setControls(state === 'awaiting_response', state === 'awaiting_response' && cfg.session.allow_replay);
          if (state === 'pre_trial') panel.reset();
          overlay.hidden = !(state === 'interrupted' || state === 'display_blocked');
          if (state === 'interrupted') {
            panel.reset();
            overlayMsg.textContent = M.interruption_message;
            overlayBtn.textContent = M.labels.continue;
            overlayBtn.focus();
          }
          if (state === 'display_blocked') {
            overlayMsg.textContent = M.display_blocked_message;
            overlayBtn.textContent = M.labels.check_again;
          }
        },
      },
    });
    this.runner = runner;
    const outcome = await runner.runBlock(block, this.trials);
    this.runner = null;
    this.sync?.resume();
    if (outcome === 'storage_error') return this.showStorageError(runner.error);
    if (outcome === 'stopped') return; // handled by requestStop
    if (block === 'practice') return this.setStage('practice_done');
    this.session.session_status = 'completed';
    this.session.completed_at = new Date().toISOString();
    this.session.ended_at = this.session.completed_at;
    this.log('main_block_completed', {});
    return this.setStage('debrief');
  }

  private displayProblem(): string | null {
    const g = cfg.geometry_opx;
    if (Math.abs(window.devicePixelRatio - this.session.display.device_pixel_ratio) > 1e-6) return 'device_pixel_ratio_changed_since_calibration';
    const fit = fitCheck(g.panel_width, g.panel_height, this.session.scale.css_px_per_opx, window.innerWidth, window.innerHeight);
    if (!fit.fits) return `viewport_too_small (${fit.viewport_width}x${fit.viewport_height} < ${fit.required_width}x${fit.required_height})`;
    if (document.visibilityState === 'hidden') return 'page_hidden';
    return null;
  }

  private onWatch(type: WatchEvent, detail: Record<string, unknown>) {
    const invalidates = !!INVALIDATING[type];
    const aborted = invalidates && this.runner ? this.runner.interrupt(type) : false;
    this.log(`display_${type}`, { ...detail, aborted_presentation: aborted, runner_state: this.runner?.state ?? null });
    if (type === 'pagehide' && this.sync && !this.runner?.state.startsWith('present')) void this.sync.flush();
  }

  // ---- stopping / ending ------------------------------------------------------------------------

  private requestStop() {
    if (!window.confirm(M.stop_confirm)) return;
    this.log('participant_stop_requested', { runner_state: this.runner?.state ?? null, stage: this.session.stage });
    this.runner?.stop();
    void this.endSession('stopped_by_participant');
  }

  private async endSession(status: 'stopped_by_participant' | 'ineligible_device', message?: string) {
    this.session.session_status = status;
    this.session.ended_at = new Date().toISOString();
    this.session.stage = 'stopped';
    await this.save();
    this.sync?.resume();
    if (status === 'stopped_by_participant') {
      // Participants who stop still receive the debrief.
      this.showText(this.debriefText(), M.labels.continue, () => this.goto('stopped'), 'Debrief');
    } else {
      this.showEnd(this.withCodeNote(message ?? M.ineligible_message));
    }
  }

  /** After consent a session exists, so ineligible people also get their code (needed to request deletion). */
  private withCodeNote(message: string) {
    const id = this.session?.participant_id;
    return id ? `${message} ${M.ineligible_code_note.replace('{participant_id}', id)}` : message;
  }

  private showStorageError(err: unknown) {
    this.storageFailed = true;
    this.watcher?.detach();
    mount(this.ctx.root, h('main', { class: 'text-screen' }, h('h1', {}, 'Data could not be saved'), h('p', {}, 'The study has been paused because this browser could not save data. Please make sure you are not in a private/incognito window and that your disk is not full, then reload the page to continue.'), h('pre', { class: 'error' }, String(err))));
  }

  private beforeUnload = (e: BeforeUnloadEvent) => {
    // Warn if responses are still waiting to be uploaded or the session is running.
    if (this.isActive || (this.sync && this.sync.status.pending > 0)) {
      e.preventDefault();
      e.returnValue = '';
    }
  };

  private async save() {
    try {
      await this.ctx.store.putSession(this.session);
    } catch (e) {
      this.showStorageError(e);
      throw e;
    }
  }

  private log(type: string, detail: Record<string, unknown>) {
    if (!this.session) return;
    const e: EventRecord = { session_id: this.session.session_id, trial_uid: null, attempt_id: null, type, wall_time: new Date().toISOString(), perf_ms: performance.now(), detail };
    this.ctx.store.addEvent(e).catch((err) => this.showStorageError(err));
  }

  isTerminal() {
    return !!this.session && TERMINAL.includes(this.session.session_status);
  }
}
