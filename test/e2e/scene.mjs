import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { setTimeout } from 'node:timers/promises';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import { captureDemo } from './capture-demo.mjs';

async function waitForPort(port) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const open = await new Promise((resolve) => {
      const socket = connect({ host: '127.0.0.1', port: Number(port) });
      socket.once('connect', () => { socket.end(); resolve(true); });
      socket.once('error', () => resolve(false));
    });
    if (open) return;
    await setTimeout(500);
  }
  throw new Error(`Timed out waiting for port ${port}`);
}

function pixelVariance(png) {
  let sum = 0;
  let squared = 0;
  const count = png.width * png.height;
  for (let i = 0; i < png.data.length; i += 4) {
    const value = (png.data[i] + png.data[i + 1] + png.data[i + 2]) / 3;
    sum += value;
    squared += value * value;
  }
  return squared / count - (sum / count) ** 2;
}

const [servePort, websocketPort, livePicture, captureDir] = process.argv.slice(2);
await Promise.all([waitForPort(servePort), waitForPort(websocketPort)]);
const browser = await chromium.launch({
  headless: !captureDir,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', ...(captureDir ? ['--kiosk'] : [])],
});
const errors = [];
const sockets = [];
try {
  const viewport = { width: 800, height: 600 };
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('websocket', (socket) => sockets.push(socket.url()));

  const query = captureDir ? '' : '?host=invalid.example&port=1&authKey=wrong-key';
  const response = await page.goto(`http://127.0.0.1:${servePort}/${query}`);
  assert.ok(response?.ok());
  await page.locator('#status[data-status="scene-ready"]').waitFor({ state: 'attached', timeout: 45000 });
  const canvas = page.locator('#scene canvas');
  assert.equal(await canvas.evaluate((element) => element.width), 800);
  const variance = pixelVariance(PNG.sync.read(await canvas.screenshot()));
  assert.ok(variance > 10, `Expected a rendered scene, got pixel variance ${variance}`);
  if (captureDir || livePicture === 'true') {
    const first = await canvas.screenshot();
    let moving = false;
    for (let attempt = 0; attempt < 10 && !moving; attempt++) {
      await setTimeout(150);
      moving = !first.equals(await canvas.screenshot());
    }
    assert.ok(moving, 'Gazebo must visibly move the rendered scene');
    console.log('Verified live Gazebo motion in the rendered canvas');
  }
  async function verifyStallRecovery() {
    await setTimeout(1050);
    await writeFile(`${captureDir}/ready`, '');
    const stalled = page.locator('#status[data-status="stalled"]');
    await stalled.waitFor({ timeout: 10000 });
    assert.equal(await stalled.textContent(), 'Gazebo stopped sending updates — waiting…');
    await setTimeout(1700);
    await writeFile(`${captureDir}/stalled`, '');
    await page.locator('#status[data-status="scene-ready"]').waitFor({ state: 'attached', timeout: 5000 });
    await setTimeout(1600);
    assert.equal(await page.locator('#status').isHidden(), true);
    assert.ok(pixelVariance(PNG.sync.read(await canvas.screenshot())) > 10);
    console.log('Recorded a moving scene, a paused stream and live recovery');
  }
  if (captureDir) {
    await Promise.all([captureDemo(`${captureDir}/demo.nut`, viewport), verifyStallRecovery()]);
  }
  assert.deepEqual(sockets, [`ws://127.0.0.1:${websocketPort}/`]);
  assert.deepEqual(errors, []);
  console.log(`scene-ready; canvas pixel variance ${variance.toFixed(2)}; injected WebSocket only; zero browser errors`);
} catch (error) {
  console.error(error);
  console.error('Browser diagnostics', { errors, sockets });
  process.exitCode = 1;
} finally {
  await browser.close();
}
