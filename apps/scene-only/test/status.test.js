import assert from 'node:assert/strict';
import test from 'node:test';
import { reportStatus } from '../src/status.js';

test('logs prefixed status changes and failures at the matching level', (t) => {
  const info = t.mock.method(console, 'info', () => {});
  const error = t.mock.method(console, 'error', () => {});
  for (const status of ['connecting', 'connected', 'scene-ready', 'stalled']) {
    reportStatus(status, 'Waiting');
  }
  for (const status of ['error', 'disconnected', 'ended', 'never-started', 'auth-rejected']) {
    reportStatus(status, 'Failed');
  }
  assert.deepEqual(info.mock.calls.map(call => call.arguments), Array(4).fill(['[gazebo] Waiting']));
  assert.deepEqual(error.mock.calls.map(call => call.arguments), Array(5).fill(['[gazebo] Failed']));
});
