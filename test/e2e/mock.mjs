import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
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
  async function checkOverlay(error) {
    const style = await status.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const css = getComputedStyle(element);
      return {
        centered: Math.abs(rect.x + rect.width / 2 - innerWidth / 2) < 1 &&
          Math.abs(rect.y + rect.height / 2 - innerHeight / 2) < 1,
        pointerEvents: css.pointerEvents,
        error: element.classList.contains('error'),
        color: css.color,
      };
    });
    assert.deepEqual(style, {
      centered: true, pointerEvents: 'none', error,
      color: error ? 'rgb(248, 81, 73)' : 'rgb(139, 148, 158)',
    });
  }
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
  const requests = new EventEmitter();
  const endedText = 'stream ended -- the source is gone. Reload once it is back.';
  const neverText = 'no video from the source -- it never started. Check that it is running, then reload.';
  const nextDial = () => once(requests, 'dial', { signal: AbortSignal.timeout(10000) });
  let active;
  let sendUpdate;
  if (mode !== 'example') {
    const time = new Date('2026-01-01T00:00:00Z');
    await page.clock.install({ time });
    await page.clock.pauseAt(new Date(time.getTime() + 1000));
  }
  await page.routeWebSocket('**/*', (socket) => {
    active = socket;
    sockets.push(socket.url());
    socket.onMessage((message) => {
      if (mode === 'timeout' || mode === 'refused' || sockets.length > 1) {
        requests.emit('dial');
        return;
      }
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
  const firstDial = mode === 'refused' ? nextDial() : undefined;
  await page.goto(`http://127.0.0.1:${servePort}/?host=invalid.example&port=1`);
  const waitFor = (name, timeout) => page.locator(`#status[data-status="${name}"]`)
    .waitFor({ state: 'attached', timeout });
  async function restoreAndWait() {
    const before = sockets.length;
    await page.clock.fastForward(240000);
    assert.equal(sockets.length, before);
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    await page.clock.fastForward(240000);
  }

  async function terminal(name, text, remaining = 120000) {
    if (remaining) {
      await page.clock.fastForward(remaining - 1);
      assert.notEqual(await status.getAttribute('data-status'), name);
      await page.clock.fastForward(1);
    }
    assert.equal(await status.getAttribute('data-status'), name);
    assert.equal(await status.textContent(), text);
    assert.equal(await status.isVisible(), true);
    await checkOverlay(true);
    await restoreAndWait();
    assert.equal(await status.textContent(), text);
    assert.equal(await page.locator('#scene canvas').count(), 0);
  }

  async function retry(count) {
    for (let i = 1; i <= count; i++) {
      await active.close();
      await page.locator('#scene > div').waitFor({ state: 'detached' });
      assert.equal(await status.textContent(), 'stream stopped -- reconnecting...');
      await checkOverlay(true);
      await page.clock.fastForward(1999);
      assert.equal(sockets.length, i);
      const dial = nextDial();
      await page.clock.fastForward(1);
      await dial;
      assert.equal(sockets.length, i + 1);
    }
  }

  async function exhaust(name, text) {
    await retry(5);
    await active.close();
    await page.locator('#scene > div').waitFor({ state: 'detached' });
    await terminal(name, text, 0);
  }

  if (mode === 'refused') {
    await firstDial;
    await exhaust('never-started', neverText);
  } else if (mode === 'timeout') {
    assert.equal(await status.textContent(), `Connecting to 127.0.0.1:${wsPort}…`);
    await checkOverlay(false);
    await terminal('never-started', neverText);
  } else if (mode === 'auth') {
    await waitFor('auth-rejected', 6000);
    await restoreAndWait();
    assert.equal(await status.getAttribute('data-status'), 'auth-rejected');
    assert.equal(await status.textContent(), 'Authentication rejected');
    await checkOverlay(true);
  } else {
    if (mode !== 'example') {
      for (let i = 0; i < 100 && await status.getAttribute('data-status') !== 'scene-ready'; i++) {
        await page.clock.fastForward(16);
      }
    }
    await waitFor('scene-ready', 10000);
    assert.equal(await status.isHidden(), true);
    await page.locator('#scene canvas').waitFor();
    if (mode === 'disconnect') {
      await retry(1);
      await terminal('ended', endedText, 118000);
    } else if (mode === 'exhausted') {
      await exhaust('ended', endedText);
    } else if (mode === 'example') {
      assert.equal(await page.locator('#scene-panel #scene canvas').count(), 1);
    } else {
      await page.clock.fastForward(5000);
      assert.equal(await status.getAttribute('data-status'), 'stalled');
      assert.equal(await status.textContent(), 'Gazebo stopped sending updates — waiting…');
      const canvas = page.locator('#scene canvas');
      await canvas.evaluate((element) => {
        const events = [];
        for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
          element.addEventListener(type, (event) => {
            if (type !== 'pointermove' || event.buttons === 1) events.push(type);
            element.dataset.drag = events.join(',');
          }, true);
        }
      });
      const box = await status.boundingBox();
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 30, y);
      await page.mouse.up();
      assert.equal(await canvas.getAttribute('data-drag'), 'pointerdown,pointermove,pointerup');
      await checkOverlay(false);
      sendUpdate();
      await waitFor('scene-ready', 1000);
      assert.equal(await status.isHidden(), true);
      await page.clock.fastForward(5000);
      assert.equal(await status.getAttribute('data-status'), 'stalled');
      await terminal('ended', endedText);
    }
  }
  const count = { refused: 6, exhausted: 6, disconnect: 2 }[mode] ?? 1;
  assert.deepEqual(sockets, Array(count).fill(expectedUrl));
  assert.deepEqual(failures, []);
  console.log(`Mock Gazebo browser test passed (${mode})`);
} finally {
  await browser.close();
}
