import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { captureDemo } from '../e2e/capture-demo.mjs';

test('canvas readback yields before copying and drains every rAF in timestamp order', async t => {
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
  globalThis.VideoFrame = class {
    constructor(bytes, { timestamp }) { this.timestamp = timestamp; }
    close() {}
  };
  globalThis.VideoEncoder = class {
    constructor({ output }) { this.output = output; }
    configure() {}
    encode({ timestamp }) { this.output({ timestamp, byteLength: 0, copyTo() {} }); }
    async flush() {}
    close() {}
  };
  const page = { locator: () => ({ evaluate: fn => fn({ getContext: () => gl }) }) };
  await captureDemo(dir, page);
  const expected = [1, 2].map(n => (Math.imul(2166136261 ^ n, 16777619) >>> 0).toString(16).padStart(8, '0'));
  assert.equal(readFileSync(join(dir, 'canvas.csv'), 'utf8'),
    `ms,hash\n0.000000,${expected[0]}\n17.000000,${expected[1]}\n`);
  const ivf = readFileSync(join(dir, 'demo.ivf'));
  assert.equal(ivf.readBigUInt64LE(36), 0n);
  assert.equal(ivf.readBigUInt64LE(48), 17000n);
});
