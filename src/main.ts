import './styles.css';
import { configHash, studyConfig } from './config';
import { PARTICIPANT_ID_PATTERN } from './engine/session-factory';
import { Store } from './data/store';
import type { Mode } from './types';
import type { AppContext } from './ui/app-context';
import { h, mount } from './ui/dom';
import { estimateRefreshHz } from './ui/display';
import { LabHome } from './ui/lab';
import { ParticipantFlow } from './ui/participant';
import { ResearcherDashboard } from './ui/researcher';

const root = document.getElementById('app') as HTMLElement;

async function boot() {
  // Old hash-based researcher URLs → path-based route.
  if (location.hash.startsWith('#/researcher')) history.replaceState(null, '', '/researcher');

  // In-person administration: everything runs locally on the researchers' laptop (no server).
  const inPerson = studyConfig.administration === 'in_person';
  let store: Store;
  try {
    store = await Store.open(indexedDB, undefined, { outbox: !inPerson });
  } catch (e) {
    mount(root, h('main', { class: 'text-screen' }, h('h1', {}, 'This browser cannot run the study'), h('p', {}, 'The study needs to store your answers temporarily in the browser. Please do not use a private/incognito window, allow site data, or try another up-to-date browser (Chrome, Edge, Firefox or Safari).'), h('pre', { class: 'error' }, String(e))));
    return;
  }
  void navigator.storage?.persist?.().catch(() => undefined);
  const ctx: AppContext = { store, root, configHash: await configHash(studyConfig), estRefreshHz: null };
  void estimateRefreshHz(1000).then((hz) => (ctx.estRefreshHz = hz));

  if (inPerson) {
    await new LabHome(ctx).show();
    return;
  }

  if (location.pathname.replace(/\/+$/, '') === '/researcher') {
    document.title = 'Study 2 — researcher';
    await new ResearcherDashboard(ctx).show();
    return;
  }

  const q = new URLSearchParams(location.search);
  const modeParam = (q.get('mode') ?? 'main').toLowerCase();
  const mode: Mode = modeParam === 'pilot' || modeParam === 'demo' ? modeParam : 'main';
  const pid = q.get('pid');
  const flow = new ParticipantFlow(ctx, {
    mode,
    participantId: pid && PARTICIPANT_ID_PATTERN.test(pid) ? pid : null,
    forceNew: mode === 'demo' && q.get('new') === '1',
  });
  await flow.start();
}

void boot().catch((e) => mount(root, h('pre', { class: 'error' }, String(e))));
