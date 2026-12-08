// The study interface, laid out after Figure 1 of the paper: label "A" above the first bar, label
// "B" above the second bar (separate vertical positions), a centred Replay button, and three response
// buttons in a row. All positions are in opx and scaled by s (CSS px per opx).

import type { Materials, StudyConfig } from '../config';
import type { BarFrame, PairFrame } from '../engine/presenter';
import type { ResponseCode } from '../types';
import { BarCanvas } from './bar-canvas';
import { h } from './dom';

export interface PanelHandlers {
  onResponse: (c: ResponseCode) => void;
  onReplay: () => void;
}

export class StimulusPanel {
  readonly el: HTMLDivElement;
  readonly bars: [BarCanvas, BarCanvas];
  private readonly labels: [HTMLDivElement, HTMLDivElement];
  private readonly replayBtn: HTMLButtonElement;
  private readonly responseBtns: HTMLButtonElement[];
  private lastStatus: [string, string] = ['', ''];

  constructor(private readonly cfg: StudyConfig, private readonly m: Materials, handlers: PanelHandlers | null) {
    const g = cfg.geometry_opx;
    this.bars = [new BarCanvas(cfg), new BarCanvas(cfg)];
    this.labels = [h('div', { class: 'bar-label' }), h('div', { class: 'bar-label' })];
    this.replayBtn = h('button', { class: 'stim-btn', type: 'button', disabled: true }, m.labels.replay);
    const codes: ResponseCode[] = ['first', 'second', 'equal'];
    const text = [m.labels.response_first, m.labels.response_second, m.labels.response_equal];
    this.responseBtns = codes.map((c, i) =>
      h('button', { class: 'stim-btn response', type: 'button', disabled: true, 'data-response': c }, text[i]),
    );
    if (handlers) {
      this.replayBtn.addEventListener('click', () => handlers.onReplay());
      this.responseBtns.forEach((b, i) =>
        b.addEventListener('click', () => {
          // Disable immediately (visual lock); the runner also rejects duplicates.
          this.setControls(false, false);
          handlers.onResponse(codes[i]);
        }),
      );
    }
    this.el = h('div', { class: 'stim-panel', role: 'group', 'aria-label': 'Progress bar comparison' });
    const place = (node: HTMLElement, x: number, y: number) => {
      node.style.setProperty('--x', String(x));
      node.style.setProperty('--y', String(y));
      node.classList.add('abs');
      this.el.append(node);
    };
    place(this.labels[0], g.label_x, g.label_first_y);
    place(this.bars[0].el, g.bar_x, g.bar_first_y);
    place(this.labels[1], g.label_x, g.label_second_y);
    place(this.bars[1].el, g.bar_x, g.bar_second_y);
    this.replayBtn.style.setProperty('--w', String(g.replay_width));
    place(this.replayBtn, (g.panel_width - g.replay_width) / 2, g.replay_y);
    const total = 3 * g.response_width + 2 * g.response_gap;
    const startX = g.bar_x + (g.track_width + 2 * g.border_width - total) / 2;
    this.responseBtns.forEach((b, i) => {
      b.style.setProperty('--w', String(g.response_width));
      place(b, startX + i * (g.response_width + g.response_gap), g.responses_y);
    });
    if (!cfg.session.allow_replay) this.replayBtn.hidden = true;
    this.setLabels('pending', 'pending');
  }

  setScale(s: number, dpr: number) {
    const g = this.cfg.geometry_opx;
    this.el.style.setProperty('--s', String(s));
    this.el.style.width = `${g.panel_width * s}px`;
    this.el.style.height = `${g.panel_height * s}px`;
    this.bars.forEach((b) => b.resize(s, dpr));
  }

  render(f: PairFrame) {
    this.bars[0].draw(f.first);
    this.bars[1].draw(f.second);
    this.setLabels(f.first.status, f.second.status);
  }

  reset() {
    const empty: BarFrame = { status: 'pending', fill: 0, displacementOpx: 0 };
    this.render({ elapsedMs: 0, first: empty, second: empty });
  }

  setControls(responses: boolean, replay: boolean) {
    this.responseBtns.forEach((b) => (b.disabled = !responses));
    this.replayBtn.disabled = !replay;
  }

  private setLabels(a: string, b: string) {
    if (this.lastStatus[0] === a && this.lastStatus[1] === b) return; // avoid DOM churn every frame
    this.lastStatus = [a, b];
    const suffix = this.cfg.appearance.show_running_label ? this.m.labels.running_suffix : '';
    this.labels[0].textContent = this.m.labels.bar_first + (a === 'running' ? suffix : '');
    this.labels[1].textContent = this.m.labels.bar_second + (b === 'running' ? suffix : '');
  }
}
