import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const browser = 'mcr.microsoft.com/playwright:v1.52.0-noble';
const command = `
    mkdir /work
    cp /input/package{,-lock}.json /input/test/e2e/{scene,capture-demo}.mjs /work/
    cd /work
    npm ci --workspaces=false --no-audit --no-fund
    if [[ -d /capture ]]; then
      exec xvfb-run -a -s "-screen 0 640x360x24" node scene.mjs "$@" /capture
    fi
    node scene.mjs "$@"
  `;

for (const capture of [false, true]) {
  const script = capture ? 'record_demo.sh' : 'e2e.sh';
  for (const local of [false, true]) {
    test(`${script} Docker argv with ${local ? 'local options' : 'CI defaults'}`, (t) => {
      const dir = mkdtempSync(join(tmpdir(), 'viewer-docker-'));
      t.after(() => rmSync(dir, { recursive: true, force: true }));
      for (const path of ['script/ci', 'test/e2e']) {
        cpSync(new URL('../../' + path, import.meta.url), join(dir, path), { recursive: true });
      }
      for (const tool of ['bash', 'dirname', 'mkdir', 'mktemp', 'python3', 'realpath', 'rm']) {
        symlinkSync(execFileSync('which', [tool], { encoding: 'utf8' }).trim(), join(dir, tool));
      }
      writeFileSync(join(dir, 'docker'), `#!/bin/bash
printf '%s\\0' "$@" >> "$LOG"
printf '\\0' >> "$LOG"
if [[ " $* " == *" --entrypoint ffmpeg "* ]]; then exit 42; fi
`, { mode: 0o700 });
      const env = { PATH: dir, LOG: join(dir, 'log'), GAZEBO_SRC: dir, E2E_WS_PORT: '9002', E2E_SERVE_PORT: '8080' };
      if (local) Object.assign(env, {
        VIEWER_E2E_BUILDER: 'workspace',
        VIEWER_E2E_LABELS: 'ws=test job=demo',
        VIEWER_E2E_OWNER: 'tester',
        VIEWER_E2E_IMAGE_PREFIX: 'local/viewer',
        VIEWER_E2E_WSL_GPU: '1',
        VIEWER_E2E_RENDER_DEVICE: '/dev/dxg',
      });
      const run = spawnSync('bash', ['script/ci/' + script], { cwd: dir, env, encoding: 'utf8' });
      assert.equal(run.status, capture ? 42 : 0, run.stderr);
      const log = readFileSync(env.LOG, 'utf8');
      const suffix = log.match(/viewer-producer-(\d+-\d+)/)[1];
      const domain = log.match(/ROS_DOMAIN_ID=\d+/)[0];
      const world = log.match(/source=([^,]+\/pendulum.sdf),/)[1];
      const media = capture && log.match(/source=([^,]+),target=\/capture/)[1];
      const labels = local ? ['--label', 'owner=tester', '--label', 'ws=test', '--label', 'job=demo']
        : ['--label', 'owner=gazebo_web_viewer-r1'];
      const build = local ? ['buildx', 'build', '--builder', 'workspace', '--load', ...labels] : ['build', ...labels];
      const prefix = local ? 'local/viewer' : 'gazebo-web-viewer';
      const runtime = `${prefix}:e2e-${suffix}`;
      const producer = `${prefix}:harmonic-test-${suffix}`;
      const image = `${prefix}:capture-${suffix}`;
      const start = ['run', '-d', '--init', '--network', 'host', '--name'];
      const mount = ['--mount', `type=bind,source=${world},target=/pendulum.sdf,readonly`];
      const expected = [[...build, '--target', 'runtime', '-t', runtime, '.']];
      if (capture) {
        expected.push([...build, '--build-arg', 'BROWSER_IMAGE=' + browser, '-f', 'test/e2e/capture.Dockerfile', '-t', image, 'test/e2e'],
          [...build, '--build-arg', 'TEST_TOOLS_IMAGE=test-tools:v0.43.0-rc9', '--target', 'stream', '-t', producer, dir]);
      } else {
        expected.push([...build, '-f', 'test/e2e/producer.Dockerfile', '-t', producer, 'test/e2e']);
      }
      const options = capture ? ['--mount', `type=bind,source=${media},target=/capture`] : [];
      if (capture && local) options.push('--device', '/dev/dxg', '-e', 'VIEWER_E2E_RENDER_DEVICE');
      if (local) options.push('-v', '/usr/lib/wsl:/usr/lib/wsl:ro', '-e', 'LD_LIBRARY_PATH=/usr/lib/wsl/lib', '-e', 'GALLIUM_DRIVER=d3d12');
      expected.push(
        [...start, 'viewer-producer-' + suffix, ...labels, '-e', 'GZ_PARTITION=viewer-' + suffix, '-e', domain,
          '-e', 'ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST', '-e', 'GZ_WS_PORT=9002',
          ...(capture ? ['-e', 'GZ_WORLD=/pendulum.sdf', '-e', 'GZ_WS_PUBLICATION_HZ=240', ...mount, producer, 'gz-up', 'stream']
            : ['--mount', `type=bind,source=${dir}/test/e2e/producer.sh,target=/producer.sh,readonly`,
              ...mount, '--entrypoint', 'bash', producer, '/producer.sh'])],
        [...start, 'viewer-runtime-' + suffix, ...labels, '-e', 'SERVE_PORT=8080', '-e', 'GZ_WS_PORT=9002', runtime],
        ['run', '--rm', '--init', '--network', 'host', '--ipc', 'host', ...labels, ...options,
          '--mount', `type=bind,source=${dir},target=/input,readonly`, capture ? image : browser, 'bash', '-euc', command, 'bash', '8080', '9002', 'false'],
        ['rm', '-f', 'viewer-runtime-' + suffix, 'viewer-producer-' + suffix],
        ['image', 'rm', runtime], ['image', 'rm', producer],
      );
      if (capture) expected.push(['image', 'rm', image],
        ['run', '--rm', ...(local ? labels : ['--label', 'owner=gazebo_web_viewer']),
          '--mount', `type=bind,source=${media},target=/media`, '--workdir', '/media', '--entrypoint', 'ffmpeg',
          'jrottenberg/ffmpeg:7.1-ubuntu@sha256:292a972c60356abd651d9a4f9c808c13e7473f65ad400b7eb99215f4e571931d',
          '-v', 'error', '-i', 'demo.ivf', '-fps_mode', 'passthrough', '-enc_time_base', 'demux', '-f', 'framemd5', 'source.framemd5']);
      assert.deepEqual(log.split('\0\0').slice(0, -1).map(line => line.split('\0')), expected);
    });
  }
}
