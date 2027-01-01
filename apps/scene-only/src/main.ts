import { connect } from '@gazebo-web-viewer/gz-core';
import { reportStatus } from './status.js';

const viewport = document.querySelector<HTMLElement>('#scene')!;
const overlay = document.querySelector<HTMLElement>('#status')!;
const query = import.meta.env.DEV ? new URLSearchParams(location.search) : undefined;
const target = import.meta.env.DEV
  ? { host: query?.get('host') ?? '127.0.0.1', port: query?.get('port') ?? '9002',
      authKey: query?.get('authKey') ?? '' }
  : { host: '__GZ_VIEWER_HOST__', port: '__GZ_VIEWER_PORT__', authKey: '__GZ_VIEWER_AUTH_KEY__' };

let stop = () => {};
let terminal = false;

function show(status: string, message: string) {
  const isError = reportStatus(status, message);
  overlay.classList.toggle('error', isError);
  overlay.dataset.status = status;
  overlay.textContent = message;
  overlay.hidden = status === 'scene-ready';
}

function start() {
  if (terminal) return;
  const connection = connect(target, viewport);
  const unsubscribe = connection.onStatus(({ status, message }) => {
    switch (status) {
      case 'connecting':
        show(status, `Connecting to ${target.host}:${target.port}…`);
        break;
      case 'connected':
        show(status, 'Connected. Waiting for a scene…');
        break;
      case 'scene-ready':
        show(status, 'Scene ready');
        break;
      case 'stalled':
        show(status, 'Gazebo stopped sending updates — waiting…');
        break;
      case 'ended':
      case 'never-started':
      case 'auth-rejected':
        terminal = true;
        show(status, message ?? 'Authentication rejected');
        break;
      case 'error':
      case 'disconnected':
        show(status, message ?? 'Disconnected from Gazebo');
        break;
    }
  });

  stop = () => {
    unsubscribe();
    connection.dispose();
  };
}

start();
window.addEventListener('pagehide', () => stop());
window.addEventListener('pageshow', (event) => { if (event.persisted) start(); });
