import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { setTimeout } from 'node:timers/promises';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';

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

const [servePort, websocketPort, captureDir] = process.argv.slice(2);
await Promise.all([waitForPort(servePort), waitForPort(websocketPort)]);
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const errors = [];
const sockets = [];
try {
  const viewport = { width: 800, height: 600 };
  const context = await browser.newContext({
    viewport,
    ...(captureDir && { recordVideo: { dir: '/work/recordings', size: viewport } }),
  });
  const page = await context.newPage();
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('websocket', (socket) => sockets.push(socket.url()));

  const response = await page.goto(
    `http://127.0.0.1:${servePort}/?host=invalid.example&port=1&authKey=wrong-key`,
  );
  assert.ok(response?.ok());
  await page.locator('#status[data-status="scene-ready"]').waitFor({ state: 'attached', timeout: 45000 });
  const canvas = page.locator('#scene canvas');
  assert.equal(await canvas.evaluate((element) => element.width), 800);
  const variance = pixelVariance(PNG.sync.read(await canvas.screenshot()));
  assert.ok(variance > 10, `Expected a rendered scene, got pixel variance ${variance}`);
  if (captureDir) {
    const started = Date.now();
    await setTimeout(750);
    // Move the camera around the live shapes so changes are visible in the recording.
    for (const [from, to] of [[400, 570], [570, 310], [310, 460]]) {
      await page.mouse.move(from, 320);
      await page.mouse.down();
      for (let step = 1; step <= 24; step++) {
        await page.mouse.move(from + (to - from) * step / 24, 320 - step);
        await setTimeout(65);
      }
      await page.mouse.up();
      await setTimeout(500);
    }
    await setTimeout(Math.max(0, 10500 - (Date.now() - started)));
    assert.equal(await page.locator('#status').getAttribute('data-status'), 'scene-ready');
    assert.ok(pixelVariance(PNG.sync.read(await canvas.screenshot())) > 10);
    const video = page.video();
    await context.close();
    await video.saveAs(`${captureDir}/demo.webm`);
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
