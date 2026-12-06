import { SceneManager } from 'gzweb';
import { buildTarget, describeError } from './target.js';

export { buildTarget, describeError };

/** @typedef {'connecting' | 'connected' | 'scene-ready' | 'disconnected' | 'error'} Status */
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
    current = event;
    events.dispatchEvent(new CustomEvent('status', { detail: event }));
  }

  // The public observable collapses all states other than ready into false.
  // The pinned build exposes its Transport as an ordinary property.
  const subscription = manager.transport.getConnectionStatus().subscribe((/** @type {string} */ status) => {
    if (!started) return;
    if (status === 'connected') {
      publish({ status });
    } else if (status === 'ready') {
      // SceneManager queues its first render while handling the scene message.
      frame = requestAnimationFrame(() => publish({ status: 'scene-ready' }));
    } else if (status === 'error') {
      cancelAnimationFrame(frame);
      publish({ status, message: describeError(undefined) });
    } else if (status === 'disconnected' && current.status !== 'error') {
      cancelAnimationFrame(frame);
      publish({ status });
    }
  });

  queueMicrotask(() => {
    if (disposed) return;
    try {
      const { url, authKey } = buildTarget(target);
      manager.connect(url, authKey);
      started = true;
      resize.observe(viewport);
    } catch (error) {
      publish({ status: 'error', message: describeError(error) });
    }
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
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(frame);
      resize.disconnect();
      subscription.unsubscribe();
      try {
        manager.destroy();
      } finally {
        viewport.remove();
      }
    },
  };
}
