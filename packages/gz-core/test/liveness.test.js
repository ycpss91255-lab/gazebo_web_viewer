import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as policy from '../src/liveness.js';
import { isAuthRejection } from '../src/target.js';

test('pins the reconnect and escalation settings to the reference viewer', () => {
  assert.equal(policy.MAX_RECONNECTS, 5);
  assert.equal(policy.RECONNECT_DELAY_MS, 2000);
  assert.equal(policy.CONNECT_ESCALATION_MS, 120000);
  assert.equal(policy.TERMINAL_ESCALATION_MS, 120000);
  assert.equal(policy.FRAME_STALL_POLL_MS, 1000);
  assert.equal(policy.FRAME_STALL_SAMPLES, 5);
});

test('reports a five-second stall, recovers on activity, and leaves escalation to the session', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const states = [];
  const watch = policy.watchUpdates((state) => states.push(state));
  watch.update();
  t.mock.timers.tick(4999);
  assert.deepEqual(states, []);
  t.mock.timers.tick(1);
  assert.deepEqual(states, ['stalled']);
  watch.update();
  assert.deepEqual(states, ['stalled', 'scene-ready']);
  t.mock.timers.tick(5000);
  t.mock.timers.tick(120000);
  assert.deepEqual(states, ['stalled', 'scene-ready', 'stalled']);
  watch.update();
  watch.dispose();
  t.mock.timers.tick(30000);
  assert.equal(states.length, 4);
});

test('recognizes only the WebsocketServer rejection token on the auth handshake', async () => {
  assert.equal(await isAuthRejection(new Blob(['invalid'])), true);
  assert.equal(await isAuthRejection(new Blob(['authorized'])), false);
  assert.equal(await isAuthRejection(new Blob(['invalid world'])), false);
});

const ended = { status: 'ended', message: 'stream ended -- the source is gone. Reload once it is back.' };
const never = {
  status: 'never-started',
  message: 'no video from the source -- it never started. Check that it is running, then reload.',
};

function session(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = [];
  const attempts = [];
  let closed = 0;
  const stop = policy.runSession((receive) => {
    attempts.push((status) => receive({ status }));
    return () => { closed++; };
  }, (event) => events.push(event));
  const tick = (ms) => t.mock.timers.tick(ms);
  const last = () => events.at(-1);
  function terminal(expected, remaining = 1) {
    tick(remaining);
    assert.deepEqual(last(), expected);
    const count = events.length;
    for (const emit of attempts) {
      emit('scene-ready');
      emit('disconnected');
    }
    tick(240000);
    stop();
    assert.equal(events.length, count);
    assert.equal(closed, attempts.length);
  }
  return { attempts, tick, last, terminal, stop, emit: (status) => attempts.at(-1)(status) };
}

test('connected without a scene never starts at 120 s from the first dial', (t) => {
  const { tick, emit, last, terminal, attempts } = session(t);
  assert.equal(last().status, 'connecting');
  tick(100000);
  emit('connected');
  tick(19999);
  assert.equal(last().status, 'connected');
  terminal(never);
  assert.equal(attempts.length, 1);
});

test('five retries spaced by two seconds preserve the original startup deadline', (t) => {
  const { tick, emit, last, terminal, attempts } = session(t);
  for (let i = 1; i <= 5; i++) {
    emit('error');
    emit('disconnected');
    tick(1999);
    assert.equal(attempts.length, i);
    tick(1);
    assert.equal(attempts.length, i + 1);
    attempts[i - 1]('scene-ready');
    emit('connected');
  }
  tick(109999);
  assert.equal(last().status, 'connected');
  terminal(never);
  assert.equal(attempts.length, 6);
});

for (const verdict of [never, ended]) {
  test(`failing the fifth reconnect immediately latches ${verdict.status}`, (t) => {
    const { tick, emit, last, terminal, attempts } = session(t);
    if (verdict === ended) emit('scene-ready');
    for (let i = 0; i < 5; i++) {
      emit('disconnected');
      assert.deepEqual(last(), { status: 'disconnected', message: 'stream stopped -- reconnecting...' });
      tick(2000);
    }
    emit('error');
    terminal(verdict, 0);
    assert.equal(attempts.length, 6);
  });
}

test('stall recovery cancels loss and the next stall gets a full 120 s', (t) => {
  const { tick, emit, last, terminal } = session(t);
  tick(119999);
  emit('scene-ready');
  emit('stalled');
  tick(119999);
  assert.equal(last().status, 'stalled');
  emit('scene-ready');
  tick(120000);
  assert.equal(last().status, 'scene-ready');
  emit('stalled');
  tick(119999);
  assert.equal(last().status, 'stalled');
  terminal(ended);
});

test('a scene resets the retry budget and failed redials cannot postpone loss', (t) => {
  const { tick, emit, last, terminal, attempts } = session(t);
  emit('error');
  tick(2000);
  emit('scene-ready');
  tick(120000);
  for (let i = 0; i < 5; i++) {
    emit('disconnected');
    tick(2000);
  }
  assert.equal(attempts.length, 7);
  emit('connected');
  tick(109999);
  assert.deepEqual(last(), { status: 'disconnected', message: 'stream stopped -- reconnecting...' });
  terminal(ended);
});

test('a disconnect during a stall cannot push a queued retry past the verdict', (t) => {
  const { tick, emit, terminal, attempts } = session(t);
  emit('scene-ready');
  emit('stalled');
  tick(119999);
  emit('disconnected');
  terminal(ended);
  assert.equal(attempts.length, 1);
});

test('auth rejection immediately closes the session without retries', (t) => {
  const { emit, terminal, attempts } = session(t);
  emit('auth-rejected');
  assert.equal(attempts.length, 1);
  terminal({ status: 'auth-rejected' });
  assert.equal(attempts.length, 1);
});

test('disposal cancels both a scheduled retry and escalation', (t) => {
  const { tick, emit, last, stop, attempts } = session(t);
  emit('disconnected');
  stop();
  tick(240000);
  assert.equal(last().status, 'disconnected');
  assert.equal(attempts.length, 1);
});
