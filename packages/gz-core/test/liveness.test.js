import assert from 'node:assert/strict';
import { test } from 'node:test';
import { watchUpdates } from '../src/liveness.js';
import { isAuthRejection } from '../src/target.js';

test('reports a five-second stall, recovers on activity, and ends at fifteen seconds', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const states = [];
  const watch = watchUpdates((state) => states.push(state));
  watch.update();
  t.mock.timers.tick(4999);
  assert.deepEqual(states, []);
  t.mock.timers.tick(1);
  assert.deepEqual(states, ['stalled']);
  watch.update();
  assert.deepEqual(states, ['stalled', 'scene-ready']);
  t.mock.timers.tick(5000);
  t.mock.timers.tick(10000);
  assert.deepEqual(states, ['stalled', 'scene-ready', 'stalled', 'ended']);
  watch.dispose();
  t.mock.timers.tick(30000);
  assert.equal(states.length, 4);
});

test('recognizes only the WebsocketServer rejection token on the auth handshake', async () => {
  assert.equal(await isAuthRejection(new Blob(['invalid'])), true);
  assert.equal(await isAuthRejection(new Blob(['authorized'])), false);
  assert.equal(await isAuthRejection(new Blob(['invalid world'])), false);
});
