// Researcher dashboard at /researcher. All data come from the central server; access requires a
// server-side login (shared researcher password checked by the API, signed HttpOnly session cookie).
// Nothing on this page is reachable from the participant link without logging in.

import { APP_VERSION, materials as M, studyConfig as cfg } from '../config';
import { ribbingDisplacementMm, ribbingVelocityMmS } from '../core/kinematics';
import { conditionById } from '../core/schedule';
import { barFrameAt, PairPresentation, type PresentationResult } from '../engine/presenter';
import type { ConditionId, Mode, ServerSessionInfo, SessionBundle } from '../types';
import type { AppContext } from './app-context';
import { BarCanvas } from './bar-canvas';
import { browserClock } from './display';
import { download, fmt, h, mount } from './dom';
import { StimulusPanel } from './stimulus-panel';

type Tab = 'sessions' | 'links' | 'export' | 'preview' | 'config' | 'trash';
const TABS: [Tab, string][] = [
  ['sessions', 'Sessions'],
  ['links', 'Study links'],
  ['export', 'Export'],
  ['preview', 'Stimulus preview & timing'],
  ['config', 'Configuration'],
  ['trash', 'Trash'],
];

interface Row extends ServerSessionInfo {
  session_id: string;
  participant_id: string;
  mode: Mode;
  session_status: string;
  stage: string;
  started_at: string;
  main_total: number;
  invalid_attempts: number;
  replays: number;
  calibration_status: string;
  calibration_method: string | null;
  flags: string[];
}

class HttpError extends Error {
  constructor(public status: number, public code: string, public detail?: string) {
    super(`${status} ${code}`);
  }
}

async function rget<T>(path: string): Promise<T> {
  const r = await fetch(path, { credentials: 'same-origin', cache: 'no-store' });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new HttpError(r.status, b.error ?? 'error', b.detail);
  return b as T;
}
async function rpost<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-study2-csrf': '1' }, body: JSON.stringify(body) });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new HttpError(r.status, b.error ?? 'error', b.detail ?? (b.problems ? b.problems.join('; ') : undefined));
  return b as T;
}

export class ResearcherDashboard {
  private tab: Tab = 'sessions';
  private body = h('div', { class: 'r-body' });
  private stopPreview: (() => void) | null = null;
  private user = '';
  private modeFilter = '';

  constructor(private readonly ctx: AppContext) {}

  async show(tab: Tab = this.tab) {
    this.stopPreview?.();
    this.stopPreview = null;
    try {
      this.user = (await rget<{ username: string }>('/api/researcher/me')).username;
    } catch (e) {
      if (e instanceof HttpError && e.status === 503) return this.notConfigured(e.detail);
      return this.loginScreen(e instanceof HttpError && e.status !== 401 ? `Server error: ${e.message}` : '');
    }
    this.tab = tab;
    const nav = h('nav', { class: 'r-tabs', 'aria-label': 'Researcher sections' }, ...TABS.map(([t, label]) => h('button', { type: 'button', class: t === tab ? 'active' : '', 'aria-current': t === tab ? 'page' : null, onclick: () => this.show(t) }, label)));
    const logout = h('button', { type: 'button', class: 'subtle', onclick: async () => (await rpost('/api/researcher/logout', {}), this.show()) }, `Log out (${this.user})`);
    mount(this.ctx.root, h('div', { class: 'researcher' }, h('header', { class: 'r-header' }, h('div', { class: 'row space' }, h('h1', {}, 'Study 2 replication — researcher dashboard'), logout), h('p', { class: 'muted' }, `Harrison, Yeo & Hudson (2010) Study 2 · reconstruction-based replication · app ${APP_VERSION} · ${cfg.config_version} (hash ${this.ctx.configHash}) · data: central server`)), nav, this.body));
    void this.renderTab();
  }

  private notConfigured(detail?: string) {
    mount(this.ctx.root, h('main', { class: 'text-screen' }, h('h1', {}, 'Researcher access is not configured'), h('p', {}, 'The server has no researcher credentials yet, so the dashboard is locked (fail-closed).'), h('p', { class: 'mono' }, detail ?? ''), h('p', {}, 'Add the researcher password as an environment variable in Netlify (Site configuration → Environment variables), then redeploy. See docs/09-remote-deployment.md.')));
  }

  private loginScreen(error: string) {
    const user = h('input', { id: 'ru', autocomplete: 'nickname', maxlength: 40, placeholder: 'e.g. Can' });
    const pw = h('input', { id: 'rp', type: 'password', autocomplete: 'current-password', maxlength: 256 });
    const msg = h('p', { class: 'err', role: 'alert' }, error);
    const btn = h('button', { class: 'primary', type: 'submit' }, 'Log in');
    const form = h('form', { class: 'form' }, h('label', { for: 'ru' }, 'Your name (for the activity log)'), user, h('label', { for: 'rp' }, 'Researcher password'), pw, h('span', {}), btn);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      btn.disabled = true;
      try {
        await rpost('/api/researcher/login', { name: user.value, password: pw.value });
        pw.value = '';
        await this.show('sessions');
      } catch (err) {
        btn.disabled = false;
        msg.textContent = err instanceof HttpError && err.status === 429 ? 'Too many attempts. Wait 15 minutes.' : 'Login failed.';
      }
    });
    mount(this.ctx.root, h('main', { class: 'text-screen' }, h('h1', {}, 'Researcher login'), form, msg));
    user.focus();
  }

  private async renderTab() {
    const map: Record<Tab, () => Promise<Node[]> | Node[]> = {
      sessions: () => this.sessionsTab(),
      links: () => this.linksTab(),
      export: () => this.exportTab(),
      preview: () => this.previewTab(),
      config: () => this.configTab(),
      trash: () => this.trashTab(),
    };
    this.body.replaceChildren(h('p', { class: 'muted' }, 'Loading…'));
    try {
      this.body.replaceChildren(...(await map[this.tab]()));
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) return this.loginScreen('Session expired. Please log in again.');
      this.body.replaceChildren(h('pre', { class: 'error' }, String(e)));
    }
  }

  // ---- sessions ------------------------------------------------------------------------------

  private async sessionsTab(): Promise<Node[]> {
    const { sessions } = await rget<{ sessions: Row[] }>(`/api/researcher/sessions${this.modeFilter ? `?mode=${this.modeFilter}` : ''}`);
    const filter = h('select', { id: 'mf', 'aria-label': 'Mode filter' }, ...['', 'main', 'pilot', 'demo'].map((m) => h('option', { value: m, selected: m === this.modeFilter }, m ? m.toUpperCase() : 'All modes')));
    filter.addEventListener('change', () => {
      this.modeFilter = filter.value;
      void this.renderTab();
    });
    const count = (st: string) => sessions.filter((r) => r.sync_state === st).length;
    const headers = ['Session', 'Participant', 'Mode', 'Status', 'Sync', 'Main', 'Practice', 'Attempts', 'Invalid', 'Replays', 'Calibration', 'Conflicts', 'Last sync', ''];
    return [
      h(
        'section',
        { class: 'card' },
        h('div', { class: 'row' }, h('label', { for: 'mf' }, 'Show'), filter, h('button', { type: 'button', onclick: () => void this.renderTab() }, 'Refresh')),
        h('p', { class: 'muted' }, `${sessions.length} session(s): ${count('complete')} complete · ${count('pending_sync')} completed but pending sync · ${count('in_progress')} in progress · ${count('incomplete')} incomplete. "complete" = participant finished AND the server holds all 49 main responses AND the browser reported nothing left to upload.`),
        sessions.length
          ? h('table', { class: 'grid' }, h('thead', {}, h('tr', {}, ...headers.map((t) => h('th', {}, t)))), h('tbody', {}, ...sessions.map((r) => this.row(r))))
          : h('p', { class: 'muted' }, 'No sessions yet.'),
      ),
    ];
  }

  private row(r: Row) {
    return h(
      'tr',
      { class: r.mode === 'main' ? 'mode-main' : '' },
      h('td', { class: 'mono' }, r.session_id),
      h('td', {}, r.participant_id),
      h('td', {}, r.mode),
      h('td', {}, r.session_status),
      h('td', {}, h('span', { class: `badge ${r.sync_state}` }, r.sync_state.replace('_', ' '))),
      h('td', {}, `${r.main_trials_received}/${r.main_total}`),
      h('td', {}, String(r.practice_trials_received)),
      h('td', {}, String(r.attempts_received)),
      h('td', { class: r.invalid_attempts ? 'warn-text' : '' }, String(r.invalid_attempts)),
      h('td', {}, String(r.replays)),
      h('td', {}, `${r.calibration_method ?? '—'} (${r.calibration_status})`),
      h('td', { class: r.conflicts ? 'warn-text' : '' }, String(r.conflicts)),
      h('td', {}, r.last_sync_at ? r.last_sync_at.slice(0, 16).replace('T', ' ') : '—'),
      h('td', {}, h('button', { type: 'button', onclick: () => void this.detail(r.session_id) }, 'Details')),
    );
  }

  private async detail(id: string) {
    this.body.replaceChildren(h('p', { class: 'muted' }, 'Loading…'));
    const { bundle: b, conflicts, researcher_actions } = await rget<{ bundle: SessionBundle; conflicts: { kind: string; id: string; reason: string; received_at: string }[]; researcher_actions: { at: string; by: string; action: string }[] }>(`/api/researcher/session?id=${encodeURIComponent(id)}`);
    const s = b.session;
    const valid = b.attempts.filter((a) => a.attempt_status === 'completed');
    const obs = valid.flatMap((a) => a.bars.map((x) => x.observed_ms ?? NaN)).filter(Number.isFinite);
    const maxGap = Math.max(0, ...b.attempts.map((a) => a.attempt_max_frame_interval_ms ?? 0));
    const confirmAction = async (action: 'terminate' | 'trash') => {
      const typed = prompt(`${action === 'trash' ? 'Move this session to the Trash (it can be restored from the Trash tab)' : 'Mark this in-progress session as terminated by researcher (data kept)'}?\n\nType the session ID to confirm:\n${id}`);
      if (typed === null) return;
      try {
        await rpost(`/api/researcher/session/${action}`, { session_id: id, confirm_session_id: typed.trim() });
        void this.show('sessions');
      } catch (e) {
        alert(`Not done: ${e instanceof Error ? e.message : e}`);
      }
    };
    const dc = s.device_check;
    const de = s.declarations;
    const parts: (Node | null)[] = [
      h('button', { type: 'button', onclick: () => void this.show('sessions') }, '← All sessions'),
      h(
        'section',
        { class: 'card' },
        h('h2', {}, `Session ${s.session_id}`),
        kv([
          ['Participant', s.participant_id],
          ['Mode / status / stage', `${s.mode} / ${s.session_status} / ${s.stage}`],
          ['Sync state', `${s.server?.sync_state ?? '—'} · server holds ${s.server?.main_trials_received ?? 0} main + ${s.server?.practice_trials_received ?? 0} practice responses · client reported ${s.server?.client_pending ?? '?'} item(s) pending at last sync (${s.server?.last_sync_at ?? 'never'})`],
          ['Started / completed / ended', `${s.started_at} / ${s.completed_at ?? '—'} / ${s.ended_at ?? '—'}`],
          ['Seed / algorithm', `${s.random_seed} / ${s.schedule_algorithm}`],
          ['Config / materials', `${s.config_version} (${s.config_hash}) / ${s.materials_version} (${s.materials_status})`],
          ['Calibration', s.calibration ? `${s.calibration.method}: ${fmt(s.calibration.css_px_per_mm, 3)} CSS px/mm; repeats ${(s.calibration.repeats ?? []).map((x) => x.toFixed(3)).join(', ') || '—'}; uncertainty ±${s.calibration.uncertainty_rel != null ? (s.calibration.uncertainty_rel * 100).toFixed(1) + ' %' : 'n/a'}` : 'none'],
          ['Scale', `${s.scale.scale_mode_used}, ${fmt(s.scale.css_px_per_opx, 4)} CSS px per original px (${s.scale.calibration_status})`],
          ['Display (technical)', `${s.display.viewport_width}×${s.display.viewport_height} CSS px, screen ${s.display.screen_width}×${s.display.screen_height}, DPR ${s.display.device_pixel_ratio}, ~${s.display.est_refresh_hz ?? '?'} Hz, reduced-motion ${s.display.prefers_reduced_motion}`],
          ['Device check (technical)', dc ? `${dc.eligible ? 'eligible' : 'NOT eligible'}; fine pointer ${dc.fine_pointer_available}; touch points ${dc.max_touch_points}${dc.reasons.length ? `; ${dc.reasons.join(', ')}` : ''}` : '—'],
          ['Declarations (self-report)', de ? `quiet ${de.quiet_environment}, apps closed ${de.other_apps_closed}, zoom 100 % ${de.zoom_100}, same device ${de.same_device}, no tab switching ${de.no_tab_switching}` : '—'],
          ['Flags', s.flags.join(', ') || '—'],
          ['Resumes', String(s.resume_count)],
          ['User agent', s.display.user_agent],
        ]),
        h(
          'div',
          { class: 'row' },
          h('button', { type: 'button', class: 'primary', onclick: () => void this.doExport(`scope=session&id=${encodeURIComponent(id)}`) }, 'Export session (.zip)'),
          h('button', { type: 'button', onclick: () => void this.doExport(`scope=session&id=${encodeURIComponent(id)}&format=json`) }, 'Export session (.json)'),
          s.session_status === 'in_progress' ? h('button', { type: 'button', onclick: () => void confirmAction('terminate') }, 'Mark terminated…') : null,
          h('button', { type: 'button', class: 'danger', onclick: () => void confirmAction('trash') }, 'Move to trash…'),
        ),
      ),
      h(
        'section',
        { class: 'card' },
        h('h2', {}, 'Timing diagnostics'),
        kv([
          ['Attempts (valid / invalid)', `${b.attempts.filter((a) => a.is_valid).length} / ${b.attempts.filter((a) => a.is_valid === false).length}`],
          ['Observed bar duration (completed attempts)', obs.length ? `min ${fmt(Math.min(...obs))} · median ${fmt(median(obs))} · max ${fmt(Math.max(...obs))} ms (requested ${cfg.timing.bar_duration_ms})` : '—'],
          ['Largest frame interval', `${fmt(maxGap)} ms (invalidation threshold ${cfg.timing_diagnostics.max_frame_interval_ms_invalidates} ms)`],
        ]),
        h('table', { class: 'grid small' }, h('thead', {}, h('tr', {}, ...['Attempt', 'Kind', 'Status', 'Valid', 'Reason / flags', 'First obs. ms', 'Second obs. ms', 'Max frame ms'].map((t) => h('th', {}, t)))), h('tbody', {}, ...b.attempts.map((a) => h('tr', { class: a.is_valid === false ? 'bad' : '' }, h('td', { class: 'mono' }, a.attempt_id.split('/').slice(1).join('/')), h('td', {}, a.attempt_kind), h('td', {}, a.attempt_status), h('td', {}, String(a.is_valid)), h('td', {}, [a.invalid_reason, ...a.flags].filter(Boolean).join('; ')), h('td', {}, fmt(a.bars[0]?.observed_ms)), h('td', {}, fmt(a.bars[1]?.observed_ms)), h('td', {}, fmt(a.attempt_max_frame_interval_ms)))))),
      ),
      conflicts.length ? h('section', { class: 'card warn' }, h('h2', {}, `Upload conflicts (${conflicts.length})`), h('p', { class: 'muted' }, 'Re-sent records that disagreed with an already stored final record. The original was kept; these copies are retained for audit only.'), h('ul', {}, ...conflicts.map((c) => h('li', {}, `${c.received_at} · ${c.kind} ${c.id}: ${c.reason}`)))) : null,
      researcher_actions.length ? h('section', { class: 'card' }, h('h2', {}, 'Researcher actions'), h('ul', {}, ...researcher_actions.map((a) => h('li', {}, `${a.at} · ${a.by} · ${a.action}`)))) : null,
      h('section', { class: 'card' }, h('h2', {}, 'Trial schedule (presented order)'), h('p', { class: 'muted' }, 'Responses are intentionally not displayed here; use the exports and the analysis script.'), h('table', { class: 'grid small' }, h('thead', {}, h('tr', {}, ...['Block', '#', 'Trial ID', 'First', 'Second', 'Self', 'Status', 'Attempts', 'Replays', 'Interrupted', 'Received'].map((t) => h('th', {}, t)))), h('tbody', {}, ...b.trials.map((t) => h('tr', {}, h('td', {}, t.block), h('td', {}, String(t.trial_index)), h('td', { class: 'mono' }, t.trial_id), h('td', {}, t.first_condition), h('td', {}, t.second_condition), h('td', {}, t.is_self_comparison ? 'yes' : ''), h('td', {}, t.trial_status), h('td', {}, String(t.presentation_attempt_count)), h('td', {}, String(t.replay_count)), h('td', {}, String(t.interrupted_attempt_count)), h('td', {}, ((t as unknown as { server_received_at?: string }).server_received_at ?? '').slice(11, 19))))))),
    ];
    this.body.replaceChildren(...(parts.filter(Boolean) as Node[]));
  }

  // ---- study links -----------------------------------------------------------------------------

  private async linksTab(): Promise<Node[]> {
    const st = await rget<{ settings: { demo_open: boolean; pilot_open: boolean; main_open: boolean; history: { at: string; by: string; mode: string; open: boolean }[] }; materials_problems: string[]; materials_version: string; materials_status: string }>('/api/researcher/settings');
    const base = `${location.origin}/`;
    const card = (mode: 'demo' | 'pilot' | 'main') => {
      const open = st.settings[`${mode}_open`];
      const link = mode === 'main' ? base : `${base}?mode=${mode}`;
      const a1 = h('input', { type: 'checkbox', id: `a1-${mode}` });
      const a2 = h('input', { type: 'checkbox', id: `a2-${mode}` });
      const msg = h('p', { class: 'err', role: 'alert' });
      const toggle = h('button', { type: 'button', class: open ? 'danger' : 'primary' }, open ? `Close ${mode} link` : `Open ${mode} link`);
      const locked = mode === 'main' && st.materials_problems.length > 0;
      if (locked && !open) toggle.disabled = true;
      toggle.addEventListener('click', async () => {
        try {
          await rpost('/api/researcher/settings', { mode, open: !open, arrangements_in_place: a1.checked, materials_approved: a2.checked });
          void this.show('links');
        } catch (e) {
          msg.textContent = e instanceof HttpError ? `${e.code}${e.detail ? `: ${e.detail}` : ''}` : String(e);
        }
      });
      return h(
        'section',
        { class: `card ${mode === 'main' ? 'mode-main' : ''}` },
        h('h2', {}, `${mode.toUpperCase()} link — ${open ? 'OPEN' : 'closed'}`),
        h('p', {}, h('span', { class: 'mono' }, link), ' ', h('button', { type: 'button', onclick: () => navigator.clipboard?.writeText(link) }, 'Copy')),
        h('p', { class: 'muted' }, 'Optional: append a pseudonymous code, e.g. ', h('span', { class: 'mono' }, `${link}${link.includes('?') ? '&' : '?'}pid=P01`), '. Without it the server assigns a random code.'),
        mode !== 'demo' && !open
          ? h('fieldset', {}, h('legend', {}, 'Required before opening'), h('label', { class: 'check' }, a1, ' The institutional / course arrangements required for collecting data from people (e.g. ethics approval or exemption, as applicable) are in place.'), h('label', { class: 'check' }, a2, ' The participant information, consent and debrief materials in this app have been reviewed and approved for use.'), h('p', { class: 'muted' }, 'Recorded with your username and copied into every new session. A workflow safeguard only — not a substitute for approval.'))
          : null,
        locked ? h('p', { class: 'err' }, `Main link locked: ${st.materials_problems.join('; ')}. Edit src/config/materials.json and redeploy.`) : null,
        h('div', { class: 'row' }, toggle),
        msg,
      );
    };
    return [
      h('section', { class: st.materials_problems.length ? 'card warn' : 'card ok' }, h('h2', {}, 'Participant materials'), h('p', {}, `Version ${st.materials_version}, status ${st.materials_status}.`), st.materials_problems.length ? h('ul', {}, ...st.materials_problems.map((p) => h('li', {}, p))) : h('p', {}, 'FINAL, no placeholders.'), h('p', { class: 'muted' }, M.review_note)),
      card('main'),
      card('pilot'),
      card('demo'),
      h('section', { class: 'card' }, h('h2', {}, 'History'), st.settings.history.length ? h('ul', {}, ...st.settings.history.slice().reverse().map((x) => h('li', {}, `${x.at} · ${x.by} · ${x.mode} ${x.open ? 'opened' : 'closed'}`))) : h('p', { class: 'muted' }, 'No changes yet.')),
    ];
  }

  // ---- export ----------------------------------------------------------------------------------

  private exportTab(): Node[] {
    const btn = (mode: Mode, fmtName: 'zip' | 'json') => h('button', { type: 'button', class: mode === 'main' && fmtName === 'zip' ? 'primary' : '', onclick: () => void this.doExport(`scope=mode&mode=${mode}&format=${fmtName}`) }, `All ${mode.toUpperCase()} sessions (.${fmtName})`);
    return [
      h(
        'section',
        { class: 'card' },
        h('h2', {}, 'Export research data (central server)'),
        h('p', {}, 'The .zip contains sessions.csv, trials.csv, presentation_attempts.csv, events.csv, export.json and README.txt, built on the server from the central records. Modes are never mixed. Session tokens are never exported.'),
        ...(['main', 'pilot', 'demo'] as Mode[]).map((m) => h('div', { class: 'row' }, btn(m, 'zip'), btn(m, 'json'))),
        h('p', { class: 'muted' }, 'Analyse with: python3 analysis/analyse.py <file>.zip [--mode pilot]. Keep downloaded files in a secure location as described in your protocol.'),
      ),
    ];
  }

  private async doExport(query: string) {
    const r = await fetch(`/api/researcher/export?${query}`, { credentials: 'same-origin' });
    if (!r.ok) return alert(`Export failed (${r.status})`);
    const name = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'export.zip';
    download(name, new Uint8Array(await r.arrayBuffer()), r.headers.get('content-type') ?? 'application/octet-stream');
  }

  // ---- trash -----------------------------------------------------------------------------------

  private async trashTab(): Promise<Node[]> {
    const { sessions } = await rget<{ sessions: Row[] }>('/api/researcher/trash');
    return [
      h(
        'section',
        { class: 'card' },
        h('h2', {}, 'Trash'),
        h('p', { class: 'muted' }, 'Sessions moved here are excluded from lists and exports but are not deleted. Permanent deletion (e.g. after a withdrawal request) is done deliberately in the Netlify Blobs UI/CLI, see docs/09-remote-deployment.md.'),
        sessions.length
          ? h('ul', {}, ...sessions.map((r) => h('li', {}, `${r.session_id} · ${r.participant_id} · ${r.mode} · ${r.session_status} `, h('button', { type: 'button', onclick: async () => { const t = prompt(`Restore ${r.session_id}? Type the session ID:`); if (t === null) return; try { await rpost('/api/researcher/session/restore', { session_id: r.session_id, confirm_session_id: t.trim() }); void this.show('trash'); } catch (e) { alert(String(e)); } } }, 'Restore…'))))
          : h('p', {}, 'Empty.'),
      ),
    ];
  }

  // ---- stimulus preview (local, no data) -----------------------------------------------------------

  previewTab(): Node[] {
    const s = 1;
    const dpr = window.devicePixelRatio;
    const D = cfg.timing.bar_duration_ms;
    const K = cfg.scale.original_px_per_mm;
    const rows = cfg.conditions.map((c) => {
      const bar = new BarCanvas(cfg);
      bar.resize(s, dpr);
      bar.draw({ status: 'pending', fill: 0, displacementOpx: 0 });
      const read = h('span', { class: 'mono muted' });
      return { c, bar, read, el: h('div', { class: 'preview-row' }, h('div', { class: 'preview-label' }, h('strong', {}, c.id), h('br'), `${c.v0_mm_s} → ${c.v1_mm_s} mm/s`, h('br'), read), bar.el) };
    });
    let raf = 0;
    const runAll = (fullFill: boolean) => {
      cancelAnimationFrame(raf);
      let t0: number | null = null;
      const step = (ts: number) => {
        t0 ??= ts;
        const e = ts - t0;
        for (const r of rows) {
          const f = barFrameAt(r.c, e, { durationMs: D, originalPxPerMm: K });
          r.bar.draw(fullFill && f.status === 'running' ? { ...f, fill: 1 } : f);
          r.read.textContent = `t=${(Math.min(e, D) / 1000).toFixed(2)} s  v=${ribbingVelocityMmS(r.c, e, D).toFixed(1)} mm/s  x=${ribbingDisplacementMm(r.c, e, D).toFixed(1)} mm`;
        }
        if (e < D) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };
    this.stopPreview = () => cancelAnimationFrame(raf);
    const sel = (id: string, def: ConditionId) => h('select', { id }, ...cfg.conditions.map((c) => h('option', { value: c.id, selected: c.id === def }, c.id)));
    const selA = sel('pa', 'backward_decelerating');
    const selB = sel('pb', 'still');
    const panel = new StimulusPanel(cfg, M, null);
    panel.setScale(s, dpr);
    panel.reset();
    const report = h('div', {});
    const runPair = async () => {
      const p = new PairPresentation({
        first: conditionById(cfg.conditions, selA.value as ConditionId),
        second: conditionById(cfg.conditions, selB.value as ConditionId),
        durationMs: D,
        interBarMs: cfg.timing.inter_bar_interval_ms,
        originalPxPerMm: K,
        maxFrameIntervalMs: cfg.timing_diagnostics.max_frame_interval_ms_invalidates,
        longFrameFactor: cfg.timing_diagnostics.long_frame_factor,
        durationOverrunFlagMs: cfg.timing_diagnostics.duration_overrun_flag_ms,
        invalidateOnOverrun: cfg.timing_diagnostics.invalidate_on_duration_overrun,
        clock: browserClock,
        render: (f) => panel.render(f),
      });
      const onHide = () => p.abort('visibility_hidden');
      document.addEventListener('visibilitychange', onHide);
      this.stopPreview = () => p.abort('preview_closed');
      const r = await p.start();
      document.removeEventListener('visibilitychange', onHide);
      report.replaceChildren(timingTable(r));
    };
    return [
      h('section', { class: 'card' }, h('h2', {}, 'All seven conditions (researcher inspection)'), h('p', { class: 'muted' }, 'Drawn at 1 CSS px per original px (participants see them at their calibrated size). "Animate fill" shows the real stimulus; "Full-width ribbing" keeps the bar full so the ribbing motion alone can be inspected. Runs locally; no data are stored.'), h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: () => runAll(false) }, 'Animate fill (5 s)'), h('button', { type: 'button', onclick: () => runAll(true) }, 'Full-width ribbing (5 s)')), h('div', { class: 'preview-list' }, ...rows.map((r) => r.el))),
      h('section', { class: 'card' }, h('h2', {}, 'Pair through the participant engine + timing diagnostics'), h('div', { class: 'row' }, h('label', { for: 'pa' }, 'First'), selA, h('label', { for: 'pb' }, 'Second'), selB, h('button', { type: 'button', class: 'primary', onclick: () => void runPair() }, 'Run pair')), h('div', { class: 'stim-wrap preview' }, panel.el), report),
    ];
  }

  private configTab(): Node[] {
    return [
      h('section', { class: 'card' }, h('h2', {}, 'Study configuration'), h('p', { class: 'muted' }, `src/config/study-config.json · ${cfg.config_version} · hash ${this.ctx.configHash}. The server and the participant pages are built from the same file; change it only before data collection and redeploy.`), h('pre', { class: 'code' }, JSON.stringify(cfg, null, 2))),
      h('section', { class: 'card' }, h('h2', {}, 'Participant materials'), h('p', { class: 'muted' }, `src/config/materials.json · ${M.materials_version} · ${M.status}`), h('pre', { class: 'code' }, JSON.stringify(M, null, 2))),
    ];
  }
}

function kv(rows: [string, string][]) {
  return h('table', { class: 'kv' }, ...rows.map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, v))));
}

function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function timingTable(r: PresentationResult) {
  return h(
    'table',
    { class: 'kv' },
    h('tr', {}, h('th', {}, 'Result'), h('td', {}, `${r.status}, valid=${r.valid}${r.invalidReason ? ` (${r.invalidReason})` : ''}${r.flags.length ? `, flags: ${r.flags.join(', ')}` : ''}`)),
    ...r.bars.map((b) => h('tr', {}, h('th', {}, `Bar ${b.position} (${b.condition})`), h('td', {}, `observed ${fmt(b.observed_ms, 2)} ms of ${b.requested_ms}; ${b.frame_count} frames; mean interval ${fmt(b.mean_frame_interval_ms, 2)} ms; max ${fmt(b.max_frame_interval_ms, 2)} ms; long frames ${b.long_frame_count}`))),
  );
}
