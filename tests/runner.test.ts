import { describe, expect, it } from 'vitest';
import { studyConfig } from '../src/config';
import { generateSchedule } from '../src/core/schedule';
import type { ResponseCode } from '../src/types';
import { makeRunner, makeSession, openTestStore, tick, until } from './helpers';

const codes: ResponseCode[] = ['first', 'second', 'equal'];

describe('trial runner + IndexedDB persistence', () => {
  it('runs a complete main block: 49 answered trials, one valid attempt each, all saved', async () => {
    const store = await openTestStore();
    const { session, trials } = makeSession(2024);
    await store.createSession(session, trials);
    const h = makeRunner(store, session, 120);
    let outcome: string | null = null;
    const p = h.runner.runBlock('main', trials).then((o) => (outcome = o));
    let i = 0;
    while (outcome === null) {
      await until(() => h.runner.state === 'awaiting_response' || outcome !== null);
      if (outcome !== null) break;
      // controls are only enabled after both bars completed
      const last = h.frames[h.frames.length - 1];
      expect(last.first.status).toBe('completed');
      expect(last.second.status).toBe('completed');
      h.runner.respond(codes[i++ % 3]);
      await tick();
    }
    await p;
    expect(outcome).toBe('done');
    const saved = (await store.getTrials(session.session_id)).filter((t) => !t.is_practice);
    expect(saved).toHaveLength(49);
    expect(saved.every((t) => t.trial_status === 'answered' && t.response !== null)).toBe(true);
    expect(saved.every((t) => t.presentation_attempt_count === 1 && t.replay_count === 0)).toBe(true);
    for (const t of saved) {
      if (t.response === 'equal') expect(t.chosen_condition).toBeNull();
      if (t.response === 'first') expect(t.chosen_condition).toBe(t.first_condition);
      if (t.response === 'second') expect(t.chosen_condition).toBe(t.second_condition);
      expect(t.response_time_ms).not.toBeNull();
    }
    const attempts = await store.getAttempts(session.session_id);
    expect(attempts).toHaveLength(49);
    expect(attempts.every((a) => a.is_valid === true && a.attempt_status === 'completed' && a.attempt_kind === 'initial')).toBe(true);
    // Practice trials untouched by the main block
    expect((await store.getTrials(session.session_id)).filter((t) => t.is_practice).every((t) => t.response === null)).toBe(true);
  }, 60_000);

  it('response controls are disabled during presentation; double clicks create one response', async () => {
    const store = await openTestStore();
    const { session, trials } = makeSession(1);
    await store.createSession(session, trials);
    const h = makeRunner(store, session);
    void h.runner.runBlock('practice', trials);
    await until(() => h.runner.state === 'presenting' && h.frames.length > 10);
    expect(h.runner.respond('first')).toBe(false); // during presentation
    expect(h.runner.replay()).toBe(false);
    await until(() => h.runner.state === 'awaiting_response');
    expect(h.runner.respond('second')).toBe(true);
    expect(h.runner.respond('first')).toBe(false); // second click of a double click
    expect(h.runner.respond('equal')).toBe(false);
    await until(() => h.runner.state === 'pre_trial' || h.runner.state === 'presenting');
    const t = (await store.getTrials(session.session_id)).find((x) => x.block === 'practice' && x.trial_index === 1)!;
    expect(t.response).toBe('second');
    h.runner.stop();
  });

  it('replay repeats the same pair in the same order and does not create a new trial', async () => {
    const store = await openTestStore();
    const { session, trials } = makeSession(3);
    await store.createSession(session, trials);
    const h = makeRunner(store, session);
    void h.runner.runBlock('main', trials);
    await until(() => h.runner.state === 'awaiting_response');
    expect(h.runner.replay()).toBe(true);
    await until(() => h.runner.state === 'presenting');
    expect(h.runner.respond('first')).toBe(false); // no answers during replay
    await until(() => h.runner.state === 'awaiting_response');
    h.runner.respond('equal');
    await until(() => h.runner.state === 'pre_trial');
    h.runner.stop();
    const first = (await store.getTrials(session.session_id)).find((x) => x.block === 'main' && x.trial_index === 1)!;
    expect(first.replay_count).toBe(1);
    expect(first.presentation_attempt_count).toBe(2);
    expect(first.response).toBe('equal');
    const atts = (await store.getAttempts(session.session_id)).filter((a) => a.trial_uid === first.trial_uid);
    expect(atts.map((a) => a.attempt_kind).sort()).toEqual(['initial', 'replay']);
    for (const a of atts) {
      expect(a.first_condition).toBe(first.first_condition);
      expect(a.second_condition).toBe(first.second_condition);
      expect(a.is_valid).toBe(true);
    }
    expect((await store.getTrials(session.session_id)).filter((t) => !t.is_practice)).toHaveLength(49);
  });

  it('an interrupted attempt is retained, flagged, and the pair must be re-shown fully before answering', async () => {
    const store = await openTestStore();
    const { session, trials } = makeSession(4);
    await store.createSession(session, trials);
    const h = makeRunner(store, session);
    void h.runner.runBlock('main', trials);
    await until(() => h.runner.state === 'presenting' && h.frames.length > 400); // during bar B
    expect(h.runner.interrupt('visibility_hidden')).toBe(true);
    await until(() => h.runner.state === 'interrupted');
    expect(h.runner.respond('first')).toBe(false);
    expect(h.runner.replay()).toBe(false);
    expect(h.runner.continue()).toBe(true);
    await until(() => h.runner.state === 'awaiting_response');
    h.runner.respond('first');
    await until(() => h.runner.state === 'pre_trial');
    h.runner.stop();
    const t = (await store.getTrials(session.session_id)).find((x) => x.block === 'main' && x.trial_index === 1)!;
    expect(t.interrupted_attempt_count).toBe(1);
    expect(t.presentation_attempt_count).toBe(2);
    expect(t.response).toBe('first');
    const atts = (await store.getAttempts(session.session_id)).filter((a) => a.trial_uid === t.trial_uid);
    const bad = atts.find((a) => a.attempt_kind === 'initial')!;
    const good = atts.find((a) => a.attempt_kind === 'restart')!;
    expect(bad).toMatchObject({ attempt_status: 'interrupted', is_valid: false, invalid_reason: 'visibility_hidden' });
    expect(good).toMatchObject({ attempt_status: 'completed', is_valid: true });
    const events = await store.getEvents(session.session_id);
    expect(events.some((e) => e.type === 'attempt_invalidated' && e.detail.reason === 'visibility_hidden')).toBe(true);
  });

  it('an interrupted replay also forces a fresh full presentation', async () => {
    const store = await openTestStore();
    const { session, trials } = makeSession(41);
    await store.createSession(session, trials);
    const h = makeRunner(store, session);
    void h.runner.runBlock('main', trials);
    await until(() => h.runner.state === 'awaiting_response');
    h.runner.replay();
    const n = h.frames.length;
    await until(() => h.runner.state === 'presenting' && h.frames.length > n + 30);
    h.runner.interrupt('window_blur');
    await until(() => h.runner.state === 'interrupted');
    expect(h.runner.respond('second')).toBe(false);
    h.runner.continue();
    await until(() => h.runner.state === 'awaiting_response');
    h.runner.respond('second');
    await until(() => h.runner.state === 'pre_trial');
    h.runner.stop();
    const t = (await store.getTrials(session.session_id)).find((x) => x.block === 'main' && x.trial_index === 1)!;
    expect(t).toMatchObject({ replay_count: 1, presentation_attempt_count: 3, interrupted_attempt_count: 1, response: 'second' });
  });

  it('resume after a crash keeps answered trials and the schedule, and re-presents the interrupted trial', async () => {
    const store = await openTestStore();
    const { session, trials } = makeSession(77);
    await store.createSession(session, trials);
    const h = makeRunner(store, session);
    void h.runner.runBlock('main', trials);
    for (let k = 0; k < 10; k++) {
      await until(() => h.runner.state === 'awaiting_response');
      h.runner.respond('first');
      await tick();
    }
    await until(() => h.runner.state === 'presenting' && h.frames.length > 0);
    // simulate page death: the runner simply disappears mid-presentation
    h.clock.cancelFrame = () => {};
    h.clock.requestFrame = () => 0;

    const reloaded = await store.getSession(session.session_id);
    expect(reloaded!.schedule).toEqual(generateSchedule(studyConfig.conditions, 77, 2));
    const marked = await store.markRunningAttemptsInterrupted(session.session_id, 'page_unload_or_reload');
    expect(marked).toBe(1);
    const trials2 = await store.getTrials(session.session_id);
    expect(trials2.filter((t) => !t.is_practice && t.trial_status === 'answered')).toHaveLength(10);
    const t11 = trials2.find((t) => !t.is_practice && t.trial_index === 11)!;
    expect(t11.interrupted_attempt_count).toBe(1);
    expect(t11.response).toBeNull();

    const h2 = makeRunner(store, reloaded!);
    let outcome: string | null = null;
    void h2.runner.runBlock('main', trials2).then((o) => (outcome = o));
    while (outcome === null) {
      await until(() => h2.runner.state === 'awaiting_response' || outcome !== null);
      if (outcome !== null) break;
      h2.runner.respond('equal');
      await tick();
    }
    const final = (await store.getTrials(session.session_id)).filter((t) => !t.is_practice);
    expect(final.filter((t) => t.trial_status === 'answered')).toHaveLength(49);
    expect(final.filter((t) => t.trial_index <= 10).every((t) => t.response === 'first')).toBe(true);
    const a11 = (await store.getAttempts(session.session_id)).filter((a) => a.trial_uid === t11.trial_uid);
    expect(a11.map((a) => `${a.attempt_kind}:${a.attempt_status}`).sort()).toEqual(['initial:interrupted', 'restart:completed']);
  }, 60_000);

  it('participant stop during a presentation leaves the trial unanswered (never fabricated)', async () => {
    const store = await openTestStore();
    const { session, trials } = makeSession(8);
    await store.createSession(session, trials);
    const h = makeRunner(store, session);
    const p = h.runner.runBlock('main', trials);
    await until(() => h.runner.state === 'presenting' && h.frames.length > 20);
    h.runner.stop();
    expect(await p).toBe('stopped');
    const t = (await store.getTrials(session.session_id)).find((x) => x.block === 'main' && x.trial_index === 1)!;
    expect(t.response).toBeNull();
    expect(t.trial_status).toBe('pending');
    const a = (await store.getAttempts(session.session_id))[0];
    expect(a).toMatchObject({ attempt_status: 'interrupted', invalid_reason: 'participant_stop', is_valid: false });
  });

  it('blocks presentation while the display check fails', async () => {
    const store = await openTestStore();
    const { session, trials } = makeSession(9);
    await store.createSession(session, trials);
    const h = makeRunner(store, session);
    h.displayProblem.value = 'viewport_too_small';
    void h.runner.runBlock('main', trials);
    await until(() => h.runner.state === 'display_blocked');
    expect(h.runner.continue()).toBe(true);
    await until(() => h.runner.state === 'display_blocked');
    expect(h.frames).toHaveLength(0);
    h.displayProblem.value = null;
    h.runner.continue();
    await until(() => h.runner.state === 'awaiting_response');
    h.runner.stop();
  });

  it('a storage failure halts the session instead of continuing silently', async () => {
    const store = await openTestStore();
    const { session, trials } = makeSession(10);
    await store.createSession(session, trials);
    const failing = {
      putAttemptAndTrial: store.putAttemptAndTrial.bind(store),
      addEvent: store.addEvent.bind(store),
      putTrialAndSession: () => Promise.reject(new Error('QuotaExceededError (simulated)')),
    };
    const h = makeRunner(failing, session);
    const p = h.runner.runBlock('main', trials);
    await until(() => h.runner.state === 'awaiting_response');
    h.runner.respond('first');
    expect(await p).toBe('storage_error');
    expect(h.runner.state).toBe('storage_error');
  });
});
