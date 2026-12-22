import assert from 'node:assert/strict';
import test from 'node:test';
import { bufferPoses } from '../src/pose-buffer.js';

test('a pose burst supplies two renders and stops at the last real pose', () => {
  const frames = [];
  const seen = [];
  const push = bufferPoses(pose => seen.push(pose), callback => frames.push(callback));
  push(1);
  push(2);
  push(3);
  assert.equal(seen.at(-1), 2);
  assert.equal(frames.length, 1);
  frames.shift()();
  assert.deepEqual(seen, [1, 2, 3]);
  assert.equal(frames.length, 0);
  push(4);
  frames.shift()();
  assert.deepEqual(seen, [1, 2, 3, 4]);
});
