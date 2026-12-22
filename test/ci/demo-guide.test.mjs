import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('demo recording guidance covers load and both failure modes', () => {
  const guide = readFileSync(new URL('../../doc/test/TEST.md', import.meta.url), 'utf8');
  const section = guide.split('### Demo recording under load\n')[1]?.split(/^#/m)[0] ?? '';
  assert.match(section, /machine-wide exclusive lock/);
  assert.match(section, /one-minute load average before and after each run/);
  assert.match(section, /\d+ of \d+ consecutive runs passed/);
  assert.match(section, /load-sensitive/);
  assert.match(section, /source cadence/i);
  assert.match(section, /55 distinct full-canvas hashes/);
  assert.match(section, /rAF/);
});
