import { writeFile } from 'node:fs/promises';

export function prepareCanvasCapture() {
  globalThis.demoMessages = 0;
  globalThis.WebSocket = class extends WebSocket {
    constructor(...args) {
      super(...args);
      this.addEventListener('message', () => globalThis.demoMessages++);
    }
  };
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, options) {
    if (['webgl', 'webgl2', 'experimental-webgl'].includes(type)) {
      options = { ...options, preserveDrawingBuffer: true };
    }
    return getContext.call(this, type, options);
  };
}

export async function captureDemo(directory, page) {
  const canvas = page.locator('canvas');
  const result = await canvas.evaluate(element => new Promise((resolve, reject) => {
    const gl = element.getContext('webgl2') ?? element.getContext('webgl');
    const width = gl.drawingBufferWidth;
    const height = gl.drawingBufferHeight;
    const bytes = new Uint8Array(width * height * 4);
    const rgba = new Uint32Array(bytes.buffer);
    const topDown = new Uint8Array(bytes.length);
    const stride = width * 4;
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    const samples = ['ms,hash'];
    const messages = new Map();
    let initialMessages;
    const packets = [];
    const encoder = new VideoEncoder({
      output(chunk) {
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        let binary = '';
        for (let offset = 0; offset < bytes.length; offset += 8192) {
          binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
        }
        packets.push([chunk.timestamp, btoa(binary)]);
      },
      error: reject,
    });
    encoder.configure({
      codec: 'vp8', width, height, bitrate: 4_000_000, framerate: 60, latencyMode: 'realtime',
    });
    const timeout = setTimeout(() => reject(new Error('Timed out recording the canvas')), 15000);
    const available = [];
    let pending = Promise.resolve();
    let start;
    function sample(timestamp) {
      start ??= timestamp;
      initialMessages ??= globalThis.demoMessages;
      const elapsed = timestamp - start;
      if (elapsed >= 10000) {
        pending.then(() => encoder.flush()).then(() => {
          clearTimeout(timeout);
          encoder.close();
          for (const buffer of available) gl.deleteBuffer(buffer);
          resolve({
            csv: samples.join('\n') + '\n', packets, renderer, width, height,
            messages: [...messages], totalMessages: globalThis.demoMessages - initialMessages,
          });
        }, reject);
        return;
      }
      messages.set(Math.floor(elapsed / 1000), globalThis.demoMessages - initialMessages);
      if (!gl.fenceSync) {
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
        encodeFrame(elapsed);
        requestAnimationFrame(sample);
        return;
      }
      const reuse = available.pop();
      const buffer = reuse ?? gl.createBuffer();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      if (!reuse) gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes.length, gl.STREAM_READ);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      pending = pending.then(() => copyFrame(buffer, fence, elapsed));
      pending.catch(reject);
      requestAnimationFrame(sample);
    }
    async function copyFrame(buffer, fence, elapsed) {
      let status;
      do {
        await new Promise(done => setTimeout(done, 1));
        status = gl.clientWaitSync(fence, 0, 0);
      } while (status === gl.TIMEOUT_EXPIRED);
      gl.deleteSync(fence);
      if (status === gl.WAIT_FAILED) throw new Error('Canvas readback failed');
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, bytes);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      available.push(buffer);
      encodeFrame(elapsed);
    }
    function encodeFrame(elapsed) {
      let hash = 2166136261;
      for (let i = 0; i < rgba.length; i++) hash = Math.imul(hash ^ rgba[i], 16777619);
      samples.push(elapsed.toFixed(6) + ',' + (hash >>> 0).toString(16).padStart(8, '0'));
      for (let row = 0; row < height; row++) {
        topDown.set(bytes.subarray(row * stride, (row + 1) * stride), (height - row - 1) * stride);
      }
      const frame = new VideoFrame(topDown, {
        format: 'RGBA', codedWidth: width, codedHeight: height, timestamp: Math.round(elapsed * 1000),
      });
      encoder.encode(frame, { keyFrame: samples.length === 2 });
      frame.close();
    }
    requestAnimationFrame(sample);
  }), undefined, { timeout: 15000 });
  const { csv, packets, renderer, width, height, messages, totalMessages } = result;
  console.log(`WebSocket during capture: ${totalMessages} messages, cumulative per second ${messages.map(([, count]) => count).join(', ')}`);
  if (packets.length !== csv.trim().split('\n').length - 1) {
    throw new Error('Expected one encoded canvas frame for every rAF hash');
  }
  const header = Buffer.alloc(32);
  header.write('DKIF');
  header.writeUInt16LE(32, 6);
  header.write('VP80', 8);
  header.writeUInt16LE(width, 12);
  header.writeUInt16LE(height, 14);
  header.writeUInt32LE(1_000_000, 16);
  header.writeUInt32LE(1, 20);
  header.writeUInt32LE(packets.length, 24);
  const frames = packets.flatMap(([timestamp, data]) => {
    const payload = Buffer.from(data, 'base64');
    const metadata = Buffer.alloc(12);
    metadata.writeUInt32LE(payload.length);
    metadata.writeBigUInt64LE(BigInt(timestamp), 4);
    return [metadata, payload];
  });
  console.log(`Canvas renderer: ${renderer}, ${width}x${height}`);
  await Promise.all([
    writeFile(directory + '/demo.ivf', Buffer.concat([header, ...frames])),
    writeFile(directory + '/canvas.csv', csv),
  ]);
}
