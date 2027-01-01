import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

test('verification index links the January parity addendum with exactly the audited findings', () => {
  const directory = new URL('../../doc/verification/', import.meta.url);
  const name = 'parity_addendum_2027-01.md';
  const file = new URL(name, directory);
  assert.ok(existsSync(file), `Missing doc/verification/${name}`);
  const index = readFileSync(new URL('README.md', directory), 'utf8');
  assert.match(index, /\[[^\]\n]+\]\(parity_addendum_2027-01\.md\)/);
  const document = readFileSync(file, 'utf8');
  for (const path of ['apps/scene-only/index.html', 'examples/embedded-site-demo/index.html']) {
    assert.ok(document.includes(`](../../${path}#L`), `Missing source link for ${path}`);
  }
  const findings = Array.from(document.matchAll(/^### #(\d+)\s/gm), ([, id]) => Number(id));
  assert.deepEqual(findings.sort((a, b) => a - b), [1, 2, 3, 7, 10, 13, 16, 17, 18, 25, 36, 37, 47, 48, 49]);
});
