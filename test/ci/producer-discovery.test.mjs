import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

for (const [mode, script, entrypoint] of [
  ['mock', 'e2e.sh', '/producer.sh'],
  ['capture', 'record_demo.sh', 'gz-up'],
]) {
  test(`${mode} producer sets ROS discovery to LOCALHOST`, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'viewer-discovery-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, 'script/ci'), { recursive: true });
    cpSync(new URL('../e2e/', import.meta.url), join(dir, 'test/e2e'), { recursive: true });
    for (const name of ['docker-labels.sh', 'e2e.sh', script]) {
      copyFileSync(new URL(`../../script/ci/${name}`, import.meta.url), join(dir, 'script/ci', name));
    }
    writeFileSync(join(dir, 'docker'), `#!/usr/bin/env bash
if [[ "$1" == run && " $* " == *" test-producer "* ]]; then
  printf '%s\\n' "$@"
  exit 42
fi
`, { mode: 0o755 });

    const run = spawnSync('bash', [`script/ci/${script}`], {
      cwd: dir,
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        VIEWER_CAPTURE_DIR: '',
        VIEWER_RUNTIME_IMAGE: 'test-runtime',
        VIEWER_PRODUCER_IMAGE: 'test-producer',
        ROS_AUTOMATIC_DISCOVERY_RANGE: 'SUBNET',
        E2E_WS_PORT: '9002',
        E2E_SERVE_PORT: '8080',
      },
      encoding: 'utf8',
    });
    assert.equal(run.status, 42, run.stderr);
    const args = run.stdout.trimEnd().split('\n');
    assert.ok(args.includes(entrypoint), run.stdout);
    assert.deepEqual(
      args.filter((arg, index) => args[index - 1] === '-e' && arg.startsWith('ROS_AUTOMATIC_DISCOVERY_RANGE')),
      ['ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST'],
    );
  });
}
