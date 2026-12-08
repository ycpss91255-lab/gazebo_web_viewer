import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parse, stringify } from 'yaml';

const root = fileURLToPath(new URL('../../', import.meta.url));

function check(args = [], cwd = root) {
  return spawnSync(process.execPath, ['script/ci/check_release_gates.mjs', ...args], {
    cwd, encoding: 'utf8',
  });
}

test('the real release workflow passes', () => {
  const result = check();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /holds the release invariant/);
});

const publishGates = ['ci-rollup', 'call-release', 'runtime-boot', 'verify-tag-on-main', 'chromium-e2e'];
const rollupGates = {
  ATTRIBUTION: 'commit-attribution',
  DOCKER_BUILD: 'call-docker-build',
  CHROMIUM: 'chromium-e2e',
  RUNTIME_BOOT: 'runtime-boot',
  MOCK_BROWSER: 'mock-browser',
  EXAMPLE: 'example-boot',
  ARM64: 'arm64-runtime',
  TAG_MAIN: 'verify-tag-on-main',
  RELEASE_GATES: 'release-gates',
};

function fixture(t, contents) {
  const dir = mkdtempSync(join(tmpdir(), 'release-gates-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'main.yaml');
  if (contents !== undefined) writeFileSync(path, contents);
  return path;
}

for (const [name, id, mutate] of [
  ['release drops rollup', 'call-release-needs', (jobs) => delete jobs['call-release'].needs],
  ['release allows a non-push event', 'call-release-condition', (jobs) => {
    jobs['call-release'].if = "github.ref_type == 'tag'";
  }],
  ...publishGates.flatMap((gate) => [
    [`publisher drops ${gate} dependency`, 'publish-needs', (jobs) => {
      jobs['publish-image'].needs = publishGates.filter((job) => job !== gate);
    }],
    [`publisher drops ${gate} success condition`, 'publish-condition', (jobs) => {
      jobs['publish-image'].if = jobs['publish-image'].if.replace(`&& needs.${gate}.result == 'success'`, '');
    }],
  ]),
  ['publisher admits an alternate event', 'publish-condition', (jobs) => {
    jobs['publish-image'].if += " || github.event_name == 'workflow_dispatch'";
  }],
  ['rollup drops always()', 'rollup-always', (jobs) => delete jobs['ci-rollup'].if],
  ...Object.entries(rollupGates).flatMap(([variable, gate]) => [
    [`rollup drops ${gate} dependency`, 'rollup-needs', (jobs) => {
      jobs['ci-rollup'].needs = jobs['ci-rollup'].needs.filter((job) => job !== gate);
    }],
    [`rollup stops asserting ${gate}`, 'rollup-results', (jobs) => {
      jobs['ci-rollup'].steps[0].run = jobs['ci-rollup'].steps[0].run.replace(` ${variable}`, '');
    }],
  ]),
  ['rollup omits local-identifiers when present', 'rollup-needs', (jobs) => {
    jobs['local-identifiers'] = { 'runs-on': 'ubuntu-latest', steps: [{ run: 'true' }] };
  }],
  ['rollup permits an error', 'continue-on-error', (jobs) => {
    jobs['ci-rollup']['continue-on-error'] = true;
  }],
  ['matrix permits an error', 'continue-on-error', (jobs) => {
    jobs['runtime-boot'].strategy = { matrix: { include: [{ 'continue-on-error': true }] } };
  }],
  ['picture step permits an error', 'continue-on-error', (jobs) => {
    jobs['chromium-e2e'].steps[1]['continue-on-error'] = true;
  }],
  ['required job can skip', 'gate-job-condition', (jobs) => {
    jobs['runtime-boot'].if = false;
  }],
  ['required step can skip', 'gate-step-condition', (jobs) => {
    jobs['runtime-boot'].steps[1].if = false;
  }],
  ['picture check drops the live requirement', 'live-picture', (jobs) => {
    jobs['chromium-e2e'].steps[1].run = jobs['chromium-e2e'].steps[1].run.replace(' --require-live-picture', '');
  }],
  ['tag gate drops tag shape validation', 'tag-shape', (jobs) => {
    jobs['verify-tag-on-main'].steps[1].run = jobs['verify-tag-on-main'].steps[1].run.replace('bash script/ci/release_version.sh\n', '');
  }],
  ['publisher moves tag validation after the push', 'tag-shape', (jobs) => {
    const steps = jobs['publish-image'].steps;
    steps.push(...steps.splice(steps.findIndex((step) => step.id === 'version'), 1));
  }],
  ['checker job drops its invocation', 'checker-job', (jobs) => {
    jobs['release-gates'].steps.pop();
  }],
]) {
  test(name, (t) => {
    const workflow = parse(readFileSync(join(root, '.github/workflows/main.yaml'), 'utf8'));
    mutate(workflow.jobs);
    const result = check([fixture(t, stringify(workflow))]);
    assert.equal(result.status, 1, result.stderr);
    assert.ok(result.stderr.includes(`[${id}]`), result.stderr);
  });
}

for (const [name, id, contents] of [
  ['unparseable YAML', 'workflow-yaml', 'jobs: ['],
  ['empty jobs', 'workflow-jobs', 'jobs: {}'],
  ['unreadable workflow', 'workflow-read', undefined],
]) {
  test(name, (t) => {
    const result = check([fixture(t, contents)]);
    assert.equal(result.status, 2, result.stderr);
    assert.ok(result.stderr.includes(`[${id}]`), result.stderr);
  });
}

test('missing YAML dependency is diagnosed', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'release-gates-dependency-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = join(dir, 'checker.mjs');
  writeFileSync(script, readFileSync(join(root, 'script/ci/check_release_gates.mjs')));
  const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  assert.equal(result.status, 2, result.stderr);
  assert.ok(result.stderr.includes('[yaml-dependency]'), result.stderr);
});

test('tag pushes still trigger the workflow', (t) => {
  const workflow = parse(readFileSync(join(root, '.github/workflows/main.yaml'), 'utf8'));
  delete workflow.on.push.tags;
  const result = check([fixture(t, stringify(workflow))]);
  assert.equal(result.status, 1, result.stderr);
  assert.ok(result.stderr.includes('[tag-trigger]'), result.stderr);
});
