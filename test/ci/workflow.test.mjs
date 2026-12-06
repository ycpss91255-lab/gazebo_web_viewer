import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'yaml';

function workflow() {
  return parse(readFileSync(new URL('../../.github/workflows/main.yaml', import.meta.url), 'utf8'));
}

const requiredJobs = {
  ATTRIBUTION: 'commit-attribution',
  DOCKER_BUILD: 'call-docker-build',
  CHROMIUM: 'chromium-e2e',
  DEMO: 'demo-video',
};

test('the rollup requires every check and permits a skipped demo only outside PRs', () => {
  const { on, jobs } = workflow();
  assert.deepEqual(on.merge_group.types, ['checks_requested']);
  for (const event of ['push', 'pull_request', 'merge_group']) {
    assert.equal(on[event]?.paths, undefined);
    assert.equal(on[event]?.['paths-ignore'], undefined);
  }
  assert.equal(on.schedule, undefined);
  assert.equal(jobs['call-docker-build'].with.merge_group_same_repo, 'true');
  const rollup = jobs['ci-rollup'];
  assert.equal(rollup.if, 'always()');
  assert.deepEqual(new Set(rollup.needs), new Set(Object.values(requiredJobs)));
  const [step] = rollup.steps;
  for (const [name, job] of Object.entries(requiredJobs)) {
    assert.equal(step.env[name], '${{ needs.' + job + '.result }}');
  }
  const success = Object.fromEntries(Object.keys(requiredJobs).map((name) => [name, 'success']));
  const cases = [
    ['pull_request', {}, 0],
    ['pull_request', { DEMO: 'skipped' }, 1],
    ['pull_request', { DEMO: 'failure' }, 1],
    ['merge_group', { DEMO: 'skipped' }, 0],
    ['push', { DEMO: 'skipped' }, 0],
    ['push', { DEMO: 'failure' }, 1],
    ...Object.keys(requiredJobs).filter((name) => name !== 'DEMO').flatMap((name) =>
      ['failure', 'skipped', 'cancelled'].map((result) =>
        ['merge_group', { [name]: result, DEMO: 'skipped' }, 1])),
  ];
  for (const [event, results, status] of cases) {
    const run = spawnSync('bash', ['-ec', step.run], {
      env: { ...process.env, EVENT_NAME: event, ...success, ...results },
      encoding: 'utf8',
    });
    assert.equal(run.status, status, run.stdout + run.stderr);
  }
});

test('same-repo PRs record and attach the demo with job-scoped write permissions', () => {
  const { jobs } = workflow();
  const demo = jobs['demo-video'];
  assert.match(demo.if, /github\.event_name == 'pull_request'/);
  assert.match(demo.if, /head\.repo\.full_name == github\.repository/);
  assert.deepEqual(demo.permissions, { contents: 'write', 'pull-requests': 'write' });
  const recordIndex = demo.steps.findIndex(({ run }) => run === 'bash script/ci/record_demo.sh');
  const uploadIndex = demo.steps.findIndex(({ uses }) => uses?.startsWith('actions/upload-artifact@'));
  const attachIndex = demo.steps.findIndex(({ run }) => run === 'bash script/ci/post_demo.sh');
  assert.ok(recordIndex >= 0 && uploadIndex > recordIndex && attachIndex > uploadIndex);
  assert.match(demo.steps[uploadIndex].with.path, /\.demo-artifacts\/demo\.mp4/);
  assert.match(demo.steps[uploadIndex].with.path, /\.demo-artifacts\/demo\.gif/);
});

test('version tags release and publish the runtime image after the rollup', () => {
  const { on, jobs } = workflow();
  assert.equal(on.push.tags.length, 2);
  assert.deepEqual(jobs['call-release'].needs, ['ci-rollup']);
  assert.match(jobs['call-release'].uses, /release-worker\.yaml@v0\.43\.0-rc9$/);
  const publish = jobs['publish-image'];
  assert.deepEqual(publish.needs, ['ci-rollup', 'call-release']);
  assert.match(publish.if, /refs\/tags\//);
  assert.equal(publish.permissions.packages, 'write');
  const build = publish.steps.find(({ uses }) => uses?.startsWith('docker/build-push-action@'));
  assert.equal(build.with.target, 'runtime');
  assert.equal(build.with.push, true);
  assert.match(build.with.tags, /^ghcr\.io\/ycpss91255-lab\/gazebo_web_viewer:/);
});

test('release versions accept version tags and reject malformed tags', () => {
  for (const [tag, version] of [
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
