import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('the live recorder publishes poses faster than its 60 Hz browser samples', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'viewer-demo-world-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const gazebo = join(directory, 'gazebo');
  mkdirSync(join(gazebo, 'example/worlds'), { recursive: true });
  writeFileSync(join(gazebo, 'example/worlds/pendulum.sdf'), '<sdf version="1.9"><world name="pendulum"/></sdf>');
  const mountedWorld = join(directory, 'mounted-world.sdf');
  writeFileSync(join(directory, 'docker'), [
    '#!/bin/bash',
    'printf "%s\\n" "$@"',
    'for arg; do',
    '  if [[ $arg == type=bind,source=*,target=/pendulum.sdf,readonly ]]; then',
    '    source=${arg#type=bind,source=}',
    `    cp -- "\${source%,target=*}" '${mountedWorld}'`,
    '  fi',
    'done',
    '',
  ].join('\n'), { mode: 0o700 });
  const argumentsUsed = execFileSync('bash', ['script/ci/e2e.sh'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: directory + ':' + process.env.PATH,
      VIEWER_CAPTURE_DIR: directory,
      GAZEBO_SRC: gazebo,
      VIEWER_PRODUCER_IMAGE: 'stub-producer',
      VIEWER_RUNTIME_IMAGE: 'stub-runtime',
      E2E_WS_PORT: '9002',
      E2E_SERVE_PORT: '8080',
    },
  });
  const world = argumentsUsed.match(/^type=bind,source=(.*),target=\/pendulum.sdf,readonly$/m);
  assert.ok(world, 'Expected a pendulum world mounted into the real stream stage');
  const sdf = readFileSync(mountedWorld, 'utf8');
  assert.equal(sdf.match(/<visual name="tile_\d+_\d+">/g)?.length, 144, 'Expected the generated checkerboard world');
  const poseRate = Number(sdf.match(/<dynamic_pose_hertz>(\d+)<\/dynamic_pose_hertz>/)?.[1] ?? 60);
  const websocketRate = Number(argumentsUsed.match(/^GZ_WS_PUBLICATION_HZ=(\d+)$/m)?.[1]);
  assert.ok(poseRate > 60, `Expected pose publication above 60 Hz, got ${poseRate} Hz`);
  assert.ok(websocketRate >= poseRate, `WebSocket cap ${websocketRate} Hz throttles ${poseRate} Hz poses`);
});
