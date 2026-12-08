import { connect } from '@gazebo-web-viewer/gz-core';

const viewport = document.querySelector<HTMLElement>('#scene')!;
const overlay = document.querySelector<HTMLElement>('#status')!;
const query = import.meta.env.DEV ? new URLSearchParams(location.search) : undefined;
const delay = Number(new URLSearchParams(location.hash.slice(1)).get('poseDelayMs'));
const poseDelayMs = Number.isInteger(delay) && delay > 0 && delay <= 1000 ? delay : 0;
const target = import.meta.env.DEV
  ? { host: query?.get('host') ?? '127.0.0.1', port: query?.get('port') ?? '9002',
      authKey: query?.get('authKey') ?? '' }
  : { host: '__GZ_VIEWER_HOST__', port: '__GZ_VIEWER_PORT__', authKey: '__GZ_VIEWER_AUTH_KEY__' };

let stop = () => {};
let retryDelay = 1000;

function show(status: string, message: string) {
  overlay.dataset.status = status;
  overlay.textContent = message;
  overlay.hidden = status === 'scene-ready';
}

function start() {
  let deadline: number;
  let retry: number;
  const connection = connect(target, viewport, { poseDelayMs });
  const unsubscribe = connection.onStatus(({ status, message }) => {
    switch (status) {
      case 'connecting':
        show(status, `Connecting to ${target.host}:${target.port}…`);
        deadline = window.setTimeout(() => reconnect('Timed out waiting for Gazebo'), 20000);
        break;
      case 'connected':
        show(status, 'Connected. Waiting for a scene…');
        break;
      case 'scene-ready':
        clearTimeout(deadline);
        retryDelay = 1000;
        show(status, 'Scene ready');
        break;
      case 'stalled':
        show(status, 'Gazebo stopped sending updates — waiting…');
        break;
      case 'ended':
        reconnect('Gazebo stream ended', 'ended');
        break;
      case 'auth-rejected':
        stop();
        show(status, message ?? 'Authentication rejected');
        break;
      case 'error':
      case 'disconnected':
        reconnect(message ?? 'Disconnected from Gazebo');
        break;
    }
  });

  function reconnect(reason: string, status = 'disconnected') {
    stop();
    show(status, `${reason}. Retrying in ${retryDelay / 1000} s…`);
    retry = window.setTimeout(start, retryDelay);
    retryDelay = Math.min(16000, retryDelay * 2);
  }

  stop = () => {
    clearTimeout(deadline);
    clearTimeout(retry);
    unsubscribe();
    connection.dispose();
  };
}

start();
window.addEventListener('pagehide', () => stop());
window.addEventListener('pageshow', (event) => { if (event.persisted) start(); });
