import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);

export async function captureDemo(path, { width, height }) {
  await exec('ffmpeg', [
    '-nostdin', '-v', 'error', '-f', 'x11grab', '-draw_mouse', '0',
    '-framerate', '60', '-video_size', `${width}x${height}`, '-i', process.env.DISPLAY,
    '-t', '10', '-fps_mode', 'passthrough', '-enc_time_base', 'demux', '-c:v', 'ffv1', '-threads', '4',
    '-f', 'nut', path,
  ]);
}
