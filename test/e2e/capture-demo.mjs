import { writeFile } from 'node:fs/promises';

export function prepareCanvasCapture() {
  globalThis.demoMessages = 0;
  globalThis.WebSocket = class extends WebSocket {
    constructor(...args) {
      super(...args);
      this.addEventListener('message', () => globalThis.demoMessages++);
    }
  };
}

function encodeCanvas(width, height) {
  const samples = ['ms,hash'];
  const stride = width * 4;
  const topDown = new Uint8Array(stride * height);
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
    error: error => postMessage({ error: error.message }),
  });
  encoder.configure({
    codec: 'vp8', width, height, bitrate: 4_000_000, framerate: 60, latencyMode: 'realtime',
  });
  onmessage = async ({ data }) => {
    if (!data) {
      await encoder.flush();
      encoder.close();
      postMessage({ csv: samples.join('\n') + '\n', packets });
      return;
    }
    const { bytes, elapsed } = data;
    const rgba = new Uint32Array(bytes.buffer);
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
    postMessage({ bytes }, [bytes.buffer]);
  };
}

export async function captureDemo(directory, page) {
  const canvas = page.locator('canvas');
  const result = await canvas.evaluate((element, encoderSource) => new Promise((resolve, reject) => {
    const gl = element.getContext('webgl2') ?? element.getContext('webgl');
    const width = gl.drawingBufferWidth;
    const height = gl.drawingBufferHeight;
    const size = width * height * 4;
    const pool = [];
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    const messages = new Map();
    let initialMessages;
    const source = '(' + encoderSource + ')(' + width + ',' + height + ')';
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    const timeout = setTimeout(() => fail(new Error('Timed out recording the canvas')), 15000);
    function finish() {
      clearTimeout(timeout);
      worker.terminate();
      for (const buffer of available) gl.deleteBuffer(buffer);
    }
    function fail(error) {
      finish();
      reject(error);
    }
    worker.onerror = event => fail(new Error(event.message));
    worker.onmessage = ({ data }) => {
      if (data.bytes) return pool.push(data.bytes);
      if (data.error) return fail(new Error(data.error));
      finish();
      resolve({
        ...data, renderer, width, height,
        messages: [...messages], totalMessages: globalThis.demoMessages - initialMessages,
      });
    };
    const available = [];
    let pending = Promise.resolve();
    let start;
    function sample(timestamp) {
      start ??= timestamp;
      initialMessages ??= globalThis.demoMessages;
      const elapsed = timestamp - start;
      if (elapsed >= 10000) {
        pending.then(() => worker.postMessage(null), fail);
        return;
      }
      messages.set(Math.floor(elapsed / 1000), globalThis.demoMessages - initialMessages);
      if (!gl.fenceSync) {
        const bytes = pool.pop() ?? new Uint8Array(size);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
        transferFrame(bytes, elapsed);
        requestAnimationFrame(sample);
        return;
      }
      const reuse = available.pop();
      const buffer = reuse ?? gl.createBuffer();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      if (!reuse) gl.bufferData(gl.PIXEL_PACK_BUFFER, size, gl.STREAM_READ);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      pending = pending.then(() => copyFrame(buffer, fence, elapsed));
      pending.catch(fail);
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
      const bytes = pool.pop() ?? new Uint8Array(size);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, bytes);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      available.push(buffer);
      transferFrame(bytes, elapsed);
    }
    function transferFrame(bytes, elapsed) {
      worker.postMessage({ bytes, elapsed }, [bytes.buffer]);
    }
    requestAnimationFrame(sample);
  }), encodeCanvas.toString(), { timeout: 15000 });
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
