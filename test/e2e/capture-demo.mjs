import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';

const exec = promisify(execFile);

export function prepareCanvasCapture() {
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, options) {
    if (['webgl', 'webgl2', 'experimental-webgl'].includes(type)) {
      options = { ...options, preserveDrawingBuffer: true };
    }
    return getContext.call(this, type, options);
  };
}

export async function captureDemo(directory, { width, height }, page) {
  const video = exec('ffmpeg', [
    '-nostdin', '-v', 'error', '-f', 'x11grab', '-draw_mouse', '0',
    '-framerate', '60', '-video_size', `${width}x${height}`, '-i', process.env.DISPLAY,
    '-t', '10', '-fps_mode', 'passthrough', '-enc_time_base', 'demux', '-c:v', 'ffv1', '-threads', '4',
    '-f', 'nut', directory + '/demo.nut',
  ]);
  const canvas = page.locator('canvas');
  const pixels = canvas.evaluate(element => new Promise(resolve => {
    const gl = element.getContext('webgl2') ?? element.getContext('webgl');
    const width = gl.drawingBufferWidth;
    const height = gl.drawingBufferHeight;
    const bytes = new Uint8Array(width * height * 4);
    const rgba = new Uint32Array(bytes.buffer);
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    const samples = ['ms,hash'];
    let start;
    function sample(timestamp) {
      start ??= timestamp;
      const elapsed = timestamp - start;
      if (elapsed >= 10000) {
        resolve({ csv: samples.join('\n') + '\n', renderer, width, height });
        return;
      }
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      let hash = 2166136261;
      for (let i = 0; i < rgba.length; i++) hash = Math.imul(hash ^ rgba[i], 16777619);
      samples.push(elapsed.toFixed(6) + ',' + (hash >>> 0).toString(16).padStart(8, '0'));
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  }), undefined, { timeout: 15000 });
  const [, { csv, renderer, width: canvasWidth, height: canvasHeight }] = await Promise.all([video, pixels]);
  console.log(`Canvas renderer: ${renderer}, ${canvasWidth}x${canvasHeight}`);
  await writeFile(directory + '/canvas.csv', csv);
}
