import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPosePlayback } from '../src/pose-playback.js';

function message(ms, x, w = 1) {
  return {
    header: { stamp: { sec: 1, nsec: ms * 1e6 } },
    pose: [{ name: 'pendulum::arm', position: { x, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w } }],
  };
}

test('plays timestamped poses through a delivery gap without extrapolating', () => {
  const playback = createPosePlayback(250);
  playback.push(message(0, 0), 0);
  playback.push(message(100, 2, -1), 180);
  assert.equal(playback.sample(300).pose[0].position.x, 1);
  assert.equal(playback.sample(300).pose[0].orientation.w, 1);
  assert.equal(playback.sample(400).pose[0].position.x, 2);
  assert.equal(playback.sample(200), undefined);
});
