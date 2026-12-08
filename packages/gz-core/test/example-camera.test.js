import assert from 'node:assert/strict';
import test from 'node:test';

import { frameExampleWorld } from '../src/example-camera.js';

test('the pendulum starts with a side view centered on the swing', () => {
  const calls = [];
  const scene = {
    defaultCameraPosition: { set: (...values) => calls.push(values) },
    defaultCameraLookAt: { set: (...values) => calls.push(values) },
    resetView: () => calls.push('reset'),
  };
  frameExampleWorld(scene, 'shapes');
  assert.deepEqual(calls, []);
  frameExampleWorld(scene, 'pendulum');
  assert.deepEqual(calls, [[1.2, -4, 2.4], [0, 0, 1.45], 'reset']);
});
