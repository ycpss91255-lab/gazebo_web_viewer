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
      jobs['publish-image'].if = jobs['publish-image'].if.replace(`needs.${gate}.result == 'success'`, 'true');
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
    jobs['local-identifiers'] ??= { 'runs-on': 'ubuntu-latest', steps: [{ run: 'true' }] };
    jobs['ci-rollup'].needs = jobs['ci-rollup'].needs.filter((job) => job !== 'local-identifiers');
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
  ['runtime boot cannot replace checkout with a stub', 'runtime-boot', (jobs) => {
    jobs['runtime-boot'].steps[0] = { run: "mkdir -p script/ci && echo 'exit 0' > script/ci/runtime_boot_smoke.sh" };
  }],
  ['runtime boot cannot append work', 'runtime-boot', (jobs) => {
    jobs['runtime-boot'].steps.push({ run: 'true' });
  }],
  ['Docker build cannot substitute the reusable workflow', 'docker-build-worker', (jobs) => {
    jobs['call-docker-build'].uses = jobs['call-docker-build'].uses.replace('build-worker', 'other-worker');
  }],
  ['Docker build must build the runtime image', 'docker-build-worker', (jobs) => {
    jobs['call-docker-build'].with.build_runtime = false;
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

const manualGuard = 'bash script/ci/check_republish.sh "$GITHUB_REF_NAME" "$GITHUB_SHA"';

test('manual tag dispatch can republish after verifying the existing release', () => {
  const { jobs } = parse(readFileSync(join(root, '.github/workflows/main.yaml'), 'utf8'));
  const publish = jobs['publish-image'];
  assert.match(publish.if, /\|\| github.event_name == 'workflow_dispatch'\)/);
  assert.ok(publish.steps.some((step) =>
    step.if === "github.event_name == 'workflow_dispatch'" && step.run === manualGuard));
});

for (const [name, ids, mutate] of [
  ['publisher loses all publication signals', ['publishing-jobs-are-identifiable'], ({ jobs }) => {
    const publisher = jobs['publish-image'];
    delete publisher.permissions;
    publisher.steps = publisher.steps.filter((step) => !step.uses?.startsWith('docker/'));
  }],
  ['publisher drops the manual republish guard', ['manual-republish-guard'], ({ jobs }) => {
    jobs['publish-image'].steps = jobs['publish-image'].steps.filter((step) => step.run !== manualGuard);
  }],
  ...[
    { permissions: { packages: 'write' }, steps: [{ run: 'docker push ghcr.io/ycpss91255-lab/gazebo_web_viewer:latest' }] },
    { steps: [{ run: 'docker push ghcr.io/ycpss91255-lab/gazebo_web_viewer:latest' }] },
    { steps: [{ run: 'true' }], permissions: { packages: 'write' } },
    { steps: [{ uses: 'docker/build-push-action@v7', with: { push: true } }] },
    { uses: 'ycpss91255-lab/base/.github/workflows/release-worker.yaml@v0.43.0-rc9' },
  ].map((publisher, index) => [
    `unexpected publisher detected via ${['push and permission', 'push', 'permission', 'action', 'reusable workflow'][index]}`,
    ['publishing-jobs-are-identifiable', 'publishing-job-is-behind-the-picture-gate'],
    ({ jobs }) => {
      jobs['sneaky-publish'] = {
        if: "startsWith(github.ref, 'refs/tags/')",
        ...(!publisher.uses && { 'runs-on': 'ubuntu-latest' }),
        ...publisher,
      };
    },
  ]),
  ...[
    'gh api -X POST repos/o/r/releases',
    'gh api --method=PATCH /orgs/o/packages/container/p',
    'twine upload dist/*',
    'ctr images push registry.example/image',
    'regctl image copy a b',
    'regctl registry login registry.example',
    'helm push chart.tgz oci://registry.example/charts',
    'curl --upload-file artifact https://registry.example/upload',
    'curl -T artifact https://registry.example/upload',
  ].map((run) => [
    `unexpected publisher detected via ${run}`,
    ['publishing-jobs-are-identifiable', 'publishing-job-is-behind-the-picture-gate'],
    ({ jobs }) => {
      jobs['sneaky-publish'] = { 'runs-on': 'ubuntu-latest', permissions: { contents: 'read' }, steps: [{ run }] };
    },
  ]),
  ['unexpected publisher detected via local reusable workflow with inherited secrets',
    ['publishing-jobs-are-identifiable', 'publishing-job-is-behind-the-picture-gate'],
    ({ jobs }) => {
      jobs['sneaky-publish'] = { uses: './.github/workflows/pub.yaml', secrets: 'inherit' };
    },
  ],
  ...[
    ['/usr/bin/gh', '/usr/bin/gh api -XPOST repos/o/r/releases'],
    ['quoted bash command', 'bash -c "gh api -XPOST repos/o/r/releases"'],
    ['quoted eval command', 'eval "gh api -XPOST repos/o/r/releases"'],
    ['shell alias', 'alias g=gh; g api -XPOST repos/o/r/releases'],
    ['curl release POST', 'curl -X POST https://api.github.com/repos/o/r/releases -d @b.json'],
    ['curl release asset payload', 'curl --data-binary @asset https://uploads.github.com/repos/o/r/releases/1/assets'],
  ].map(([form, run]) => [
    `wrapped or alternate publisher detected via ${form}`,
    ['publishing-jobs-are-identifiable', 'publishing-job-is-behind-the-picture-gate'],
    ({ jobs }) => {
      jobs['sneaky-publish'] = { 'runs-on': 'ubuntu-latest', permissions: { contents: 'read' }, steps: [{ run }] };
    },
  ]),
  ...[
    ['destructured repos', 'const {repos} = github.rest; await repos.createRelease({})'],
    ['request route', "await github.request('POST /repos/o/r/releases')"],
    ['bracket access', "await github.rest.repos['createRelease']({})"],
  ].map(([form, script]) => [
    `wrapped or alternate publisher detected via GitHub Script ${form}`,
    ['publishing-jobs-are-identifiable', 'publishing-job-is-behind-the-picture-gate'],
    ({ jobs }) => {
      jobs['sneaky-publish'] = {
        'runs-on': 'ubuntu-latest',
        permissions: { contents: 'read' },
        steps: [{ uses: 'actions/github-script@v7', with: { script } }],
      };
    },
  ]),
  ...[
    'gh api -XPOST repos/o/r/releases',
    'gh api -X POST repos/o/r/releases',
    'gh api --method=POST repos/o/r/releases',
    'gh api repos/o/r/releases -f tag_name=v1.2.3',
    'gh api repos/o/r/releases -F tag_name=v1.2.3',
    'gh api repos/o/r/releases --field=tag_name=v1.2.3',
    'gh api repos/o/r/releases --raw-field tag_name=v1.2.3',
    'gh api repos/o/r/releases --input payload.json',
    'gh api repos/o/r/deployments -XPOST',
    'gh api -X GET --method POST repos/o/r/releases',
    'gh api --method GET -XPOST repos/o/r',
    'gh api "-XPOST" repos/o/r',
    "gh api repos/o/r/releases '--raw-field' tag_name=v1.2.3",
    'GH=gh; $GH api -XPOST repos/o/r/releases',
    'gh api $(echo -XPOST) repos/o/r/releases',
  ].map((run) => [
    `API publisher detected via ${run}`,
    ['publishing-jobs-are-identifiable', 'publishing-job-is-behind-the-picture-gate'],
    ({ jobs }) => {
      jobs['sneaky-publish'] = { 'runs-on': 'ubuntu-latest', permissions: { contents: 'read' }, steps: [{ run }] };
    },
  ]),
  ['API publisher detected via PowerShell continuation',
    ['publishing-jobs-are-identifiable', 'publishing-job-is-behind-the-picture-gate'],
    ({ jobs }) => {
      jobs['sneaky-publish'] = {
        'runs-on': 'windows-latest',
        steps: [{ shell: 'pwsh', run: 'gh api `\n  -XPOST repos/o/r/releases' }],
      };
    },
  ],
  ['GitHub Script publisher detected via createRelease',
    ['publishing-jobs-are-identifiable', 'publishing-job-is-behind-the-picture-gate'],
    ({ jobs }) => {
      jobs['sneaky-publish'] = {
        'runs-on': 'ubuntu-latest',
        steps: [{
          uses: 'actions/github-script@v7',
          with: { script: 'await github.rest.repos.createRelease({ owner: "o", repo: "r", tag_name: "v1" })' },
        }],
      };
    },
  ],
  ...['./.github/workflows/pub.yml', 'o/r/.github/workflows/pub.yaml@v1'].flatMap((uses) =>
    ['inherit', { TOKEN: '${{ secrets.PUBLISH_TOKEN }}' }].map((secrets) => [
      `reusable workflow publisher detected via ${uses} with ${secrets === 'inherit' ? 'inherited' : 'mapped'} secrets`,
      ['publishing-jobs-are-identifiable', 'publishing-job-is-behind-the-picture-gate'],
      ({ jobs }) => { jobs['sneaky-publish'] = { uses, secrets }; },
    ])),
  ...[
    ['repository', (uses) => uses.replace('/base/', '/other/')],
    ['tag', (uses) => uses.replace(/@.*/, '@v0.0.1')],
    ['branch', (uses) => uses.replace(/@.*/, '@main')],
  ].map(([part, replace]) => [
    `release worker cannot change its ${part}`,
    ['call-release-worker'],
    ({ jobs }) => { jobs['call-release'].uses = replace(jobs['call-release'].uses); },
  ]),
  ['workflow drops the merge group trigger', ['merge-group-trigger'], ({ on }) => {
    delete on.merge_group;
  }],
  ['workflow adds a schedule trigger', ['schedule-trigger'], ({ on }) => {
    on.schedule = [{ cron: '0 0 * * *' }];
  }],
  ...['example-boot', 'mock-browser', 'arm64-runtime', 'commit-attribution'].map((gate) => [
    `required work cannot be replaced with true in ${gate}`,
    ['gate-job-work-step-is-unconditional'],
    ({ jobs }) => { jobs[gate].steps.at(-1).run = 'true'; },
  ]),
  ...['paths', 'paths-ignore'].map((filter) => [
    `tag push cannot declare ${filter}`,
    ['tag-trigger-has-no-path-filter'],
    ({ on }) => { on.push[filter] = ['nothing/**']; },
  ]),
]) {
  test(name, (t) => {
    const workflow = parse(readFileSync(join(root, '.github/workflows/main.yaml'), 'utf8'));
    mutate(workflow);
    const result = check([fixture(t, stringify(workflow))]);
    assert.equal(result.status, 1, result.stderr);
    for (const id of ids) assert.ok(result.stderr.includes(`[${id}]`), result.stderr);
  });
}

test('read-only release and registry commands are allowed', (t) => {
  const workflow = parse(readFileSync(join(root, '.github/workflows/main.yaml'), 'utf8'));
  workflow.jobs.inspect = {
    'runs-on': 'ubuntu-latest',
    permissions: { contents: 'read' },
    steps: [
      { run: 'gh api -X GET repos/o/r/releases' },
      { run: 'gh api -XPOST "--method=GET" repos/o/r/releases' },
      { run: 'gh api repos/o/r/releases --header "X-Test: -XPOST"' },
      { run: 'gh api repos/o/r/releases -- --input' },
      { uses: 'actions/github-script@v7', with: { script: 'await github.rest.repos.getRelease({})' } },
      { run: 'gh api repos/o/r/releases --method=GET -f per_page=10' },
      { run: 'gh api repos/o/r/releases; printf "%s" --input' },
      { run: 'bash -c "/usr/bin/gh api --method GET repos/o/r/releases"' },
      { run: 'curl -X GET https://api.github.com/repos/o/r/releases -d @query.json' },
      { run: 'curl -X POST https://example.org/repos/o/r/releases -d @b.json' },
      { uses: 'actions/github-script@v7', with: { script: "await github.request('GET /repos/o/r/releases')" } },
      { run: 'regctl image digest registry.example/image' },
    ],
  };
  const result = check([fixture(t, stringify(workflow))]);
  assert.equal(result.status, 0, result.stderr);
});
