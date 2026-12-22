import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveObjectURL } from 'node:buffer';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { captureDemo, prepareCanvasCapture } from '../e2e/capture-demo.mjs';

test('canvas readback yields and transfers every rAF to a worker in timestamp order', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'viewer-capture-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const timestamps = [42, 59, 10042];
  let bound;
  let pixel = 0;
  const gl = {
    drawingBufferWidth: 1, drawingBufferHeight: 1,
    getExtension() {}, getParameter() { return 'test'; },
    createBuffer: () => ({}),
    bindBuffer(target, buffer) { bound = buffer; },
    bufferData() {}, deleteBuffer() {}, flush() {},
    fenceSync: () => ({ ready: false }), deleteSync(fence) { assert.ok(fence.ready); },
    TIMEOUT_EXPIRED: 1, WAIT_FAILED: 2,
    clientWaitSync(fence) {
      if (fence.ready) return 0;
      fence.ready = true;
      return this.TIMEOUT_EXPIRED;
    },
    readPixels(x, y, w, h, format, type, offset) {
      assert.equal(offset, 0);
      const buffer = bound;
      buffer.pixel = ++pixel;
      queueMicrotask(() => { buffer.ready = true; });
    },
    getBufferSubData(target, offset, bytes) {
      assert.ok(bound.ready);
      bytes[0] = bound.pixel;
    },
  };
  globalThis.demoMessages = 0;
  globalThis.requestAnimationFrame = callback => queueMicrotask(() => callback(timestamps.shift()));
  const transfers = [];
  globalThis.Worker = class {
    constructor(url) {
      this.context = {
        VideoFrame: class {
          constructor(bytes, { timestamp }) { this.timestamp = timestamp; }
          close() {}
        },
        VideoEncoder: class {
          constructor({ output }) { this.output = output; }
          configure() {}
          encode({ timestamp }) { this.output({ timestamp, byteLength: 0, copyTo() {} }); }
          async flush() {}
          close() {}
        },
        btoa,
        postMessage: data => this.onmessage({ data }),
      };
      this.ready = resolveObjectURL(url).text().then(source => runInNewContext(source, this.context));
    }
    postMessage(message, transfer = []) {
      const data = structuredClone(message, { transfer });
      for (const buffer of transfer) transfers.push(buffer.byteLength);
      this.ready = this.ready.then(() => this.context.onmessage({ data })).catch(error => this.onerror(error));
    }
    terminate() {}
  };
  const page = { locator: () => ({ evaluate: (fn, arg) => fn({ getContext: () => gl }, arg) }) };
  await captureDemo(dir, page);
  assert.deepEqual(transfers, [0, 0]);
  const expected = [1, 2].map(n => (Math.imul(2166136261 ^ n, 16777619) >>> 0).toString(16).padStart(8, '0'));
  assert.equal(readFileSync(join(dir, 'canvas.csv'), 'utf8'),
    `ms,hash\n0.000000,${expected[0]}\n17.000000,${expected[1]}\n`);
  const ivf = readFileSync(join(dir, 'demo.ivf'));
  assert.equal(ivf.readBigUInt64LE(36), 0n);
  assert.equal(ivf.readBigUInt64LE(48), 17000n);
});

test('capture keeps the viewer WebGL context settings', () => {
  globalThis.HTMLCanvasElement = class {
    getContext(type, options) { return options; }
  };
  globalThis.WebSocket = class {};
  prepareCanvasCapture();
  const options = { antialias: true };
  assert.deepEqual(new HTMLCanvasElement().getContext('webgl2', options), options);
});
