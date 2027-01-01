import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const [servePort, wsPort, mode = 'scene'] = process.argv.slice(2);
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage();
  const failures = [];
  page.on('pageerror', (error) => failures.push(error.message));
  const status = page.locator('#status');
  const expectedUrl = `ws://127.0.0.1:${wsPort}/`;
  const poseTopic = '/world/mock/dynamic_pose/info';
  const poses = Buffer.from(`pub,${poseTopic},gz.msgs.Pose_V,`);
  const protos = Buffer.from(`syntax = "proto3";
    package gz.msgs;
    message StringMsg_V { repeated string data = 1; }
    message Scene { repeated string model = 1; repeated string light = 2; }
    message Publisher { string topic = 1; string msg_type = 2; }
    message Publishers { repeated Publisher publisher = 1; }
    message Pose_V { repeated string pose = 1; }`);
  const sockets = [];
  let sendUpdate;
  if (mode !== 'example') {
    const time = new Date('2026-01-01T00:00:00Z');
    await page.clock.install({ time });
    await page.clock.pauseAt(new Date(time.getTime() + 1000));
  }
  await page.routeWebSocket('**/*', (socket) => {
    sockets.push(socket.url());
    socket.onMessage((message) => {
      if (mode === 'timeout') return;
      const [op, topic, , key] = message.toString().split(',');
      if (op === 'auth' && key === 'wrong-key') socket.send(Buffer.from('invalid'));
      if (op === 'protos') socket.send(protos);
      if (op === 'topics-types') {
        const publishers = [poseTopic, '/world/mock/scene/info'].map((name) => Buffer.concat([
          Buffer.from([10, name.length + 2, 10, name.length]), Buffer.from(name),
        ]));
        socket.send(Buffer.concat([Buffer.from('pub,topics-types,gz.msgs.Publishers,'), ...publishers]));
      }
      if (op === 'worlds') {
        socket.send(Buffer.concat([
          Buffer.from('pub,worlds,gz.msgs.StringMsg_V,'),
          Buffer.from([10, 4]), Buffer.from('mock'),
        ]));
      }
      if (op === 'scene') socket.send(Buffer.from('pub,scene,gz.msgs.Scene,'));
      if (op === 'sub' && topic === poseTopic) sendUpdate = () => socket.send(poses);
    });
  });
  await page.goto(`http://127.0.0.1:${servePort}/?host=invalid.example&port=1`);
  const waitFor = (name, timeout) => page.locator(`#status[data-status="${name}"]`)
    .waitFor({ state: 'attached', timeout });
  async function restoreAndWait() {
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    await page.clock.fastForward(240000);
  }

  async function terminal(name, text) {
    await page.clock.fastForward(119999);
    assert.notEqual(await status.getAttribute('data-status'), name);
    await page.clock.fastForward(1);
    assert.equal(await status.getAttribute('data-status'), name);
    assert.equal(await status.textContent(), text);
    assert.equal(await status.isVisible(), true);
    await restoreAndWait();
    assert.equal(await status.textContent(), text);
    assert.equal(await page.locator('#scene canvas').count(), 0);
  }

  if (mode === 'timeout') {
    assert.equal(await status.textContent(), `Connecting to 127.0.0.1:${wsPort}…`);
    await terminal('never-started', 'no video from the source -- it never started. Check that it is running, then reload.');
  } else if (mode === 'auth') {
    await waitFor('auth-rejected', 6000);
    await restoreAndWait();
    assert.equal(await status.getAttribute('data-status'), 'auth-rejected');
    assert.equal(await status.textContent(), 'Authentication rejected');
  } else {
    if (mode === 'scene') {
      for (let i = 0; i < 100 && await status.getAttribute('data-status') !== 'scene-ready'; i++) {
        await page.clock.fastForward(16);
      }
    }
    await waitFor('scene-ready', 10000);
    assert.equal(await status.isHidden(), true);
    await page.locator('#scene canvas').waitFor();
    if (mode === 'example') {
      assert.equal(await page.locator('#scene-panel #scene canvas').count(), 1);
    } else {
      await page.clock.fastForward(5000);
      assert.equal(await status.getAttribute('data-status'), 'stalled');
      assert.equal(await status.textContent(), 'Gazebo stopped sending updates — waiting…');
      sendUpdate();
      await waitFor('scene-ready', 1000);
      assert.equal(await status.isHidden(), true);
      await page.clock.fastForward(5000);
      assert.equal(await status.getAttribute('data-status'), 'stalled');
      await terminal('ended', 'stream ended -- the source is gone. Reload once it is back.');
    }
  }
  assert.deepEqual(sockets, [expectedUrl]);
  assert.deepEqual(failures, []);
  console.log(`Mock Gazebo browser test passed (${mode})`);
} finally {
  await browser.close();
}
