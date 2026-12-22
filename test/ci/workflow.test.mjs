import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parse } from 'yaml';

function workflow() {
  return parse(readFileSync(new URL('../../.github/workflows/main.yaml', import.meta.url), 'utf8'));
}

const requiredJobs = {
  ATTRIBUTION: 'commit-attribution',
  LOCAL_IDENTIFIERS: 'local-identifiers',
  DOCKER_BUILD: 'call-docker-build',
  CHROMIUM: 'chromium-e2e',
  RUNTIME_BOOT: 'runtime-boot',
  MOCK_BROWSER: 'mock-browser',
  EXAMPLE: 'example-boot',
  ARM64: 'arm64-runtime',
  TAG_MAIN: 'verify-tag-on-main',
  RELEASE_GATES: 'release-gates',
};

test('the rollup requires all required checks to succeed', () => {
  const { on, jobs } = workflow();
  assert.deepEqual(on.merge_group.types, ['checks_requested']);
  for (const event of ['push', 'pull_request', 'merge_group']) {
    assert.equal(on[event]?.paths, undefined);
    assert.equal(on[event]?.['paths-ignore'], undefined);
  }
  assert.equal(on.schedule, undefined);
  assert.equal(jobs['call-docker-build'].with.merge_group_same_repo, 'true');
  const rollup = jobs['ci-rollup'];
  const [step] = rollup.steps;
  const checks = rollup.needs.map((job) => {
    const variable = Object.keys(step.env).find((name) => step.env[name] === '${{ needs.' + job + '.result }}');
    assert.ok(variable, `rollup must bind the result of ${job}`);
    return variable;
  });
  const success = Object.fromEntries(checks.map((name) => [name, 'success']));
  const cases = [
    [success, 0, 'all checks succeeded'],
    ...checks.flatMap((name) =>
      ['failure', 'skipped', 'cancelled'].map((result) =>
        [{ ...success, [name]: result }, 1, `${name} is ${result}`])),
  ];
  for (const [env, status, label] of cases) {
    const run = spawnSync('bash', ['-ec', step.run], { env, encoding: 'utf8' });
    assert.equal(run.status, status, `${label}\n${run.stdout}${run.stderr}`);
  }
});

test('release-gates rejects an empty CI suite and runs every matching file', (t) => {
  const { jobs } = workflow();
  assert.ok(jobs['ci-rollup'].needs.includes(requiredJobs.RELEASE_GATES));
  const step = jobs[requiredJobs.RELEASE_GATES].steps.find(({ run }) => run?.includes('node --test'));
  const cwd = mkdtempSync(join(tmpdir(), 'ci-suite-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, 'test/ci'), { recursive: true });
  const run = () => spawnSync('bash', ['-ec', `node() { printf '%s\\n' "$@"; }
${step.run}`], { cwd, encoding: 'utf8' });
  assert.equal(run().status, 1, 'an empty suite must fail before invoking Node');

  for (const file of ['a.test.mjs', 'b.test.mjs', 'helper.mjs']) {
    writeFileSync(join(cwd, 'test/ci', file), '');
  }
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '--test\ntest/ci/a.test.mjs\ntest/ci/b.test.mjs\n');
});

test('the local identifier job always runs its regression test and tracked-file scan', () => {
  const { jobs } = workflow();
  const job = jobs['local-identifiers'];
  assert.equal(job.if, undefined);
  assert.equal(job['continue-on-error'], undefined);
  const steps = job.steps.filter(({ run }) => run?.includes('local_identifiers'));
  assert.deepEqual(steps.map(({ run }) => run), [
    'python3 test/ci/local_identifiers_test.py',
    'python3 script/ci/check_local_identifiers.py',
  ]);
  for (const step of steps) {
    assert.equal(step.if, undefined);
    assert.equal(step['continue-on-error'], undefined);
  }
});

test('demo recording and attachment are local PR steps', () => {
  const { jobs } = workflow();
  assert.ok(!Object.hasOwn(jobs, 'demo-video'), 'CI must not have a demo-video job');
  assert.doesNotMatch(JSON.stringify(jobs), /record_demo\.sh|post_demo\.sh|DEMO_VIDEO_TOKEN/);
});

test('version tags release and publish the runtime image after the rollup', () => {
  const { on, jobs } = workflow();
  assert.equal(on.push.tags.length, 2);
  assert.match(jobs['call-release'].uses, /release-worker\.yaml@v0\.43\.0-rc9$/);
  const publish = jobs['publish-image'];
  assert.equal(publish.permissions.packages, 'write');
  const build = publish.steps.find(({ uses }) => uses?.startsWith('docker/build-push-action@'));
  assert.equal(build.with.target, 'runtime');
  assert.equal(build.with.push, true);
  assert.match(build.with.tags, /^ghcr\.io\/ycpss91255-lab\/gazebo_web_viewer:/);
});

test('release versions accept version tags and reject malformed tags', () => {
  for (const [tag, version] of [
    ['v0.1.0', '0.1.0'],
    ['v1.2.3', '1.2.3'],
    ['v1.2.3-rc.1', '1.2.3-rc.1'],
    ['main', null],
    ['1.2.3', null],
    ['v1.2.3-!', null],
  ]) {
    const script = new URL('../../script/ci/release_version.sh', import.meta.url);
    const run = spawnSync('bash', [script.pathname], {
      env: { ...process.env, GITHUB_REF_NAME: tag },
      encoding: 'utf8',
    });
    assert.equal(run.status, version === null ? 1 : 0, run.stderr);
    if (version === null) {
      assert.match(run.stderr, /Expected a release tag/);
    } else {
      assert.equal(run.stdout.trim(), version);
    }
  }
});

test('CI boots the example image and exercises the embedded scene in Chromium', () => {
  const job = workflow().jobs['example-boot'];
  assert.ok(job, 'missing example-boot job');
  assert.equal(job.steps.at(-1).run, 'bash script/ci/example_boot.sh');
});

test('CI builds and smoke-tests the runtime natively on ARM64', () => {
  const job = workflow().jobs['arm64-runtime'];
  assert.ok(job, 'missing arm64-runtime job');
  assert.equal(job['runs-on'], 'ubuntu-24.04-arm');
  assert.equal(job.steps.at(-1).run, 'docker build --platform linux/arm64 --target runtime-test .');
});
