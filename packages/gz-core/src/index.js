import { SceneManager } from 'gzweb';
import { frameExampleWorld } from './example-camera.js';
import { describeError } from './describeError.js';
import { buildTarget, isAuthRejection } from './target.js';

import { runSession, watchUpdates } from './liveness.js';

export { buildTarget, describeError };

/** @typedef {'connecting' | 'connected' | 'scene-ready' | 'disconnected' | 'error' | 'stalled' | 'ended' | 'never-started' | 'auth-rejected'} Status */
/** @typedef {{ status: Status, message?: string }} StatusEvent */

let nextId = 0;

/**
 * Mounts the canvas created by SceneManager in an empty viewport element.
 * @param {Parameters<typeof buildTarget>[0]} target
 * @param {HTMLElement} canvasEl
 */
export function connect(target, canvasEl) {
  const events = new EventTarget();
  /** @type {StatusEvent} */
  let current = { status: 'connecting' };
  const dispose = runSession((receive) => openScene(target, canvasEl, receive), (event) => {
    current = event;
    events.dispatchEvent(new CustomEvent('status', { detail: event }));
  });

  return {
    /** @param {(event: StatusEvent) => void} listener */
    onStatus(listener) {
      /** @param {Event} event */
      const receive = (event) => listener(/** @type {CustomEvent<StatusEvent>} */ (event).detail);
      events.addEventListener('status', receive);
      listener(current);
      return () => events.removeEventListener('status', receive);
    },
    dispose,
  };
}

function openScene(target, canvasEl, receiveStatus) {
  let current = 'connecting';
  let disposed = false;
  let started = false;
  let frame = 0;
  const viewport = document.createElement('div');
  viewport.id = `gazebo-scene-${++nextId}`;
  viewport.style.cssText = 'width:100%;height:100%';
  canvasEl.append(viewport);
  const manager = new SceneManager({ elementId: viewport.id });
  const resize = new ResizeObserver(() => manager.resize());

  /** @param {StatusEvent} event */
  function publish(event) {
    if (disposed) return;
    current = event.status;
    receiveStatus(event);
  }

  const transport = manager.transport;
  let ready = false;
  const activity = watchUpdates((status) => publish({ status }));

  // SceneManager has installed its callbacks before Transport reports ready.
  function trackSceneTopics() {
    for (const suffix of ['dynamic_pose/info', 'scene/info']) {
      const topic = transport.getSubscribedTopics().get(`/world/${transport.getWorld()}/${suffix}`);
      if (!topic) continue;
      const receive = topic.cb;
      topic.cb = (message) => {
        receive(message);
        if (ready && !disposed) activity.update();
      };
    }
  }

  // The public observable collapses all states other than ready into false.
  // The pinned build exposes its Transport as an ordinary property.
  const subscription = manager.transport.getConnectionStatus().subscribe((/** @type {string} */ status) => {
    if (!started) return;
    if (status === 'connected') {
      publish({ status });
    } else if (status === 'ready') {
      // SceneManager queues its first render while handling the scene message.
      frame = requestAnimationFrame(() => {
        trackSceneTopics();
        frameExampleWorld(manager.scene, transport.getWorld());
        ready = true;
        activity.update();
        publish({ status: 'scene-ready' });
      });
    } else if (status === 'error') {
      cancelAnimationFrame(frame);
      publish({ status, message: describeError(undefined) });
    } else if (status === 'disconnected' && current !== 'error') {
      cancelAnimationFrame(frame);
      publish({ status });
    }
  });

  queueMicrotask(() => {
    if (disposed) return;
    try {
      const { url, authKey } = buildTarget(target);
      manager.connect(url, authKey);
      if (authKey) {
        const socket = transport.ws;
        const receive = socket.onmessage;
        socket.onmessage = async (event) => {
          if (current === 'connecting' && event.data instanceof Blob && event.data.size === 7) {
            if (await isAuthRejection(event.data)) {
              publish({ status: 'auth-rejected', message: 'Authentication rejected' });
              return;
            }
          }
          if (!disposed) receive.call(socket, event);
        };
      }
      started = true;
      resize.observe(viewport);
    } catch (error) {
      publish({ status: 'error', message: describeError(error) });
    }
  });

  return () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frame);
    activity.dispose();
    resize.disconnect();
    subscription.unsubscribe();
    try {
      manager.destroy();
    } finally {
      viewport.remove();
    }
  };
}
