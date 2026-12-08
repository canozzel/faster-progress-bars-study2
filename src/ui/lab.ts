// In-person sessions on the researchers' laptop (no server).
// The researcher calibrates the laptop screen once, confirms that the participant has signed the
// paper consent form, starts the session, and afterwards exports the data (ZIP) to copy it to the
// university's secure storage. Data never leave this browser unless the researcher exports them.

import { APP_VERSION, materials as M, materialsProblems, studyConfig as cfg } from '../config';
import { buildExportFiles, exportZip } from '../data/export';
import { PARTICIPANT_ID_PATTERN } from '../engine/session-factory';
import type { CalibrationProfile, Mode, SessionRecord } from '../types';
import type { AppContext } from './app-context';
import { download, h, mount } from './dom';
import { ParticipantFlow } from './participant';
import { plausible, profileBase, runCardCalibration } from './remote-checks';
import { ResearcherDashboard } from './researcher';

export const LAB_CALIBRATION_KEY = 'lab_calibration';
const MODES: Mode[] = ['main', 'pilot', 'demo'];

/** A calibration only holds for the screen, scaling and zoom it was made with. */
export function calibrationStillValid(c: CalibrationProfile | undefined): c is CalibrationProfile {
  return !!c && c.device_pixel_ratio === window.devicePixelRatio && c.screen_width === screen.width && c.screen_height === screen.height;
}

export function nextParticipantCode(sessions: SessionRecord[]): string {
  const nums = sessions.map((s) => /^P(\d+)$/.exec(s.participant_id)?.[1]).filter(Boolean).map(Number);
  return `P${String((nums.length ? Math.max(...nums) : 0) + 1).padStart(2, '0')}`;
}

export class LabHome {
  constructor(private readonly ctx: AppContext) {}

  async show() {
    document.body.classList.remove('participant-mode');
    document.title = 'Study 2 — in-person sessions';
    const cal = await this.ctx.store.getMeta<CalibrationProfile>(LAB_CALIBRATION_KEY);
    const sessions = (await this.ctx.store.listSessions()).sort((a, b) => b.started_at.localeCompare(a.started_at));
    mount(
      this.ctx.root,
      h(
        'div',
        { class: 'researcher' },
        h('header', { class: 'r-header' }, h('h1', {}, 'Study 2 replication — in-person sessions'), h('p', { class: 'muted' }, `Runs on this laptop only; no data are sent anywhere. App ${APP_VERSION} · ${cfg.config_version} · materials ${M.materials_version} (${M.status})`)),
        this.calibrationCard(cal),
        this.startCard(cal, sessions),
        await this.sessionsCard(sessions),
        this.exportCard(cal),
        h('details', { class: 'card' }, h('summary', {}, 'Stimulus preview & timing check (researcher only)'), ...new ResearcherDashboard(this.ctx).previewTab()),
      ),
    );
  }

  // ---- laptop calibration -------------------------------------------------------------------------

  private calibrationCard(cal: CalibrationProfile | undefined) {
    const valid = calibrationStillValid(cal);
    const status = !cal
      ? 'Not calibrated yet. Calibrate before the first session.'
      : valid
        ? `Calibrated ${cal.created_at.slice(0, 16).replace('T', ' ')} with ${cal.method}: ${cal.css_px_per_mm.toFixed(3)} CSS px/mm (screen ${cal.screen_width}×${cal.screen_height}, pixel ratio ${cal.device_pixel_ratio}).`
        : 'The screen, scaling or browser zoom has changed since the last calibration. Calibrate again before the next session.';
    const btn = h('button', { type: 'button', class: valid ? '' : 'primary', onclick: () => this.calibrate() }, valid ? 'Calibrate again' : 'Calibrate this screen');
    return h('section', { class: `card ${valid ? 'ok' : 'warn'}` }, h('h2', {}, '1. Laptop screen calibration'), h('p', {}, status), h('p', { class: 'muted' }, 'Set the browser zoom to 100 % (Cmd/Ctrl + 0) and keep it there. Use the same laptop, screen and browser for every session.'), btn);
  }

  private calibrate(note?: string) {
    const R = cfg.remote;
    const area = h('div', {});
    const card = h('button', { type: 'button', class: 'primary' }, 'Use a bank/ID card');
    const ruler = h('button', { type: 'button' }, 'Use a ruler');
    const save = async (p: CalibrationProfile) => {
      await this.ctx.store.putMeta(LAB_CALIBRATION_KEY, p);
      await this.show();
    };
    card.addEventListener('click', async () => {
      area.replaceChildren(h('p', {}, M.card_instructions.replace('{n}', String(R.card_repeats))));
      const holder = h('div', {});
      area.append(holder);
      const prof = await runCardCalibration(holder, () => (area.firstElementChild!.textContent = M.calibration_inconsistent));
      if (!prof) return this.calibrate(M.calibration_inconsistent);
      if (!plausible(prof.css_px_per_mm)) return this.calibrate(M.calibration_implausible);
      await save(prof);
    });
    ruler.addEventListener('click', () => {
      const input = h('input', { inputmode: 'decimal', id: 'mm', 'aria-label': 'Length in millimetres' });
      const ok = h('button', { class: 'primary', type: 'button' }, 'Save');
      ok.addEventListener('click', async () => {
        const mm = Number(input.value.replace(',', '.'));
        const ppm = R.ruler_reference_css_px / mm;
        if (!(mm > 0) || !plausible(ppm)) return this.calibrate(M.calibration_implausible);
        await save({ method: 'ruler', reference_css_px: R.ruler_reference_css_px, measured_mm: mm, css_px_per_mm: ppm, repeats: [ppm], uncertainty_rel: null, adjust_step_css_px: 1, ...profileBase() });
      });
      area.replaceChildren(h('p', {}, M.ruler_instructions), h('div', { class: 'cal-ruler', style: `width:${R.ruler_reference_css_px}px` }), h('div', { class: 'row' }, h('label', { for: 'mm' }, 'Length (mm):'), input, ok));
      input.focus();
    });
    const cancel = h('button', { type: 'button', class: 'subtle', onclick: () => this.show() }, 'Cancel');
    mount(this.ctx.root, h('main', { class: 'text-screen' }, h('h1', {}, 'Calibrate the laptop screen'), h('p', {}, 'Do this once before the sessions, with the browser zoom at 100 %.'), note ? h('p', { class: 'err', role: 'alert' }, note) : null, h('div', { class: 'row' }, card, ruler, cancel), area));
  }

  // ---- starting a session ---------------------------------------------------------------------------

  private startCard(cal: CalibrationProfile | undefined, sessions: SessionRecord[]) {
    const code = h('input', { id: 'pid', value: nextParticipantCode(sessions.filter((s) => s.mode !== 'demo')), size: 10, 'aria-label': 'Participant code' });
    const mode = h('select', { id: 'mode' }, ...MODES.map((m) => h('option', { value: m }, m === 'main' ? 'main (real participant)' : m === 'pilot' ? 'pilot' : 'demo (researcher test, not analysed)')));
    const consent = h('input', { type: 'checkbox', id: 'consent' });
    const msg = h('p', { class: 'err', role: 'alert' });
    const start = h('button', { type: 'button', class: 'primary' }, 'Start session');
    start.addEventListener('click', () => {
      const m = mode.value as Mode;
      const pid = code.value.trim();
      const problems = materialsProblems();
      if (!calibrationStillValid(cal)) return void (msg.textContent = 'Calibrate the laptop screen first (step 1).');
      if (!PARTICIPANT_ID_PATTERN.test(pid)) return void (msg.textContent = 'Use a short code such as P07 (letters, digits, - or _), never a name.');
      if (m !== 'demo' && sessions.some((s) => s.mode === m && s.participant_id === pid)) return void (msg.textContent = `Code ${pid} has already been used in ${m} mode on this laptop.`);
      if (m !== 'demo' && !consent.checked) return void (msg.textContent = 'Confirm that the participant has signed the paper consent form.');
      if ((cfg.in_person.require_final_materials_for as string[]).includes(m) && problems.length) return void (msg.textContent = `The ${m} mode is locked until the materials are approved and marked FINAL: ${problems.join('; ')}.`);
      void this.run(m, pid, cal);
    });
    return h(
      'section',
      { class: 'card mode-main' },
      h('h2', {}, '2. Start a session'),
      h('p', { class: 'muted' }, 'Before starting: the participant has read the information sheet, had the chance to ask questions and signed the paper consent form. Write the participant code on their debrief sheet. Do not write the code on the consent form.'),
      h('div', { class: 'row' }, h('label', { for: 'pid' }, 'Participant code'), code, h('label', { for: 'mode' }, 'Mode'), mode),
      h('label', { class: 'check' }, consent, ' The participant has signed the paper consent form (not needed for demo).'),
      h('div', { class: 'row' }, start),
      msg,
    );
  }

  private async run(mode: Mode, participantId: string, calibration: CalibrationProfile, resumeSessionId?: string) {
    const flow = new ParticipantFlow(this.ctx, { mode, participantId, forceNew: false, inPerson: { calibration, resumeSessionId, onFinished: () => void this.show() } });
    await flow.start();
  }

  // ---- sessions on this laptop ------------------------------------------------------------------------

  private async sessionsCard(sessions: SessionRecord[]) {
    const rows = await Promise.all(
      sessions.map(async (s) => {
        const trials = await this.ctx.store.getTrials(s.session_id);
        const answered = trials.filter((t) => !t.is_practice && t.trial_status === 'answered').length;
        const resume = s.session_status === 'in_progress' ? h('button', { type: 'button', onclick: () => void this.resume(s) }, 'Resume') : null;
        const del = h('button', { type: 'button', class: 'subtle', onclick: () => void this.remove(s) }, 'Delete…');
        return h('tr', {}, h('td', { class: 'mono' }, s.participant_id), h('td', {}, s.mode), h('td', {}, s.session_status), h('td', {}, `${answered}/49`), h('td', {}, s.started_at.slice(0, 16).replace('T', ' ')), h('td', { class: 'mono small' }, s.session_id), h('td', {}, resume, ' ', del));
      }),
    );
    return h(
      'section',
      { class: 'card' },
      h('h2', {}, '3. Sessions on this laptop'),
      sessions.length
        ? h('table', { class: 'grid' }, h('thead', {}, h('tr', {}, ...['Code', 'Mode', 'Status', 'Main answered', 'Started', 'Session ID', ''].map((t) => h('th', {}, t)))), h('tbody', {}, ...rows))
        : h('p', { class: 'muted' }, 'No sessions yet.'),
      h('p', { class: 'muted' }, 'Withdrawal request: find the participant code, press Delete and type the session ID. This permanently removes the session from this laptop; also delete it from any exported files.'),
    );
  }

  private async resume(s: SessionRecord) {
    const cal = await this.ctx.store.getMeta<CalibrationProfile>(LAB_CALIBRATION_KEY);
    if (!calibrationStillValid(cal)) return alert('The screen has changed since calibration. Restore the original screen and zoom, or calibrate again before resuming.');
    await this.run(s.mode, s.participant_id, cal, s.session_id);
  }

  private async remove(s: SessionRecord) {
    const typed = prompt(`Permanently delete session ${s.session_id} (participant ${s.participant_id}, ${s.mode}) from this laptop?\nThis cannot be undone.\n\nType the session ID to confirm:`);
    if (typed === null) return;
    if (typed.trim() !== s.session_id) return alert('The session ID did not match. Nothing was deleted.');
    await this.ctx.store.deleteSession(s.session_id);
    await this.show();
  }

  // ---- export -------------------------------------------------------------------------------------------

  private exportCard(cal: CalibrationProfile | undefined) {
    const btn = (mode: Mode) =>
      h('button', { type: 'button', class: mode === 'main' ? 'primary' : '', onclick: () => void this.exportMode(mode, cal ?? null) }, `Download ${mode} data (ZIP)`);
    return h(
      'section',
      { class: 'card' },
      h('h2', {}, '4. Export'),
      h('p', {}, 'After each session day, download the ZIP and save it in your Queen Mary OneDrive study folder. Do not keep copies anywhere else.'),
      h('div', { class: 'row' }, ...MODES.map(btn)),
    );
  }

  private async exportMode(mode: Mode, calibrationProfile: CalibrationProfile | null) {
    const sessions = (await this.ctx.store.listSessions()).filter((s) => s.mode === mode);
    const bundles = await Promise.all(sessions.map((s) => this.ctx.store.getBundle(s.session_id)));
    const files = buildExportFiles({ scope: { kind: 'mode', mode }, bundles, appVersion: APP_VERSION, config: cfg, materialsMeta: { materials_version: M.materials_version, status: M.status }, calibrationProfile });
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    download(`study2_${mode}_${stamp}.zip`, exportZip(files), 'application/zip');
  }
}
