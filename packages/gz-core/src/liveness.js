export const MAX_RECONNECTS = 5;
export const RECONNECT_DELAY_MS = 2_000;
export const TERMINAL_ESCALATION_MS = 120_000;
export const CONNECT_ESCALATION_MS = 120_000;
export const FRAME_STALL_POLL_MS = 1_000;
export const FRAME_STALL_SAMPLES = 5;
const TERMINATED_TEXT = 'stream ended -- the source is gone. Reload once it is back.';
const NEVER_STARTED_TEXT =
  'no video from the source -- it never started. Check that it is running, then reload.';

export function watchUpdates(publish) {
  let stall;
  let stalled = false;

  return {
    update() {
      clearTimeout(stall);
      if (stalled) {
        stalled = false;
        publish('scene-ready');
      }
      stall = setTimeout(() => {
        stalled = true;
        publish('stalled');
      }, FRAME_STALL_POLL_MS * FRAME_STALL_SAMPLES);
    },
    dispose() {
      clearTimeout(stall);
    },
  };
}

export function runSession(open, publish) {
  let close;
  let retry;
  let deadline;
  let retries = 0;
  let seenScene = false;

  function disconnect() {
    const dispose = close;
    close = undefined;
    dispose?.();
  }

  function stop() {
    clearTimeout(deadline);
    clearTimeout(retry);
    disconnect();
  }

  function finish(event) {
    stop();
    publish(event);
  }

  function armDeadline() {
    if (deadline !== undefined) return;
    deadline = setTimeout(() => finish(seenScene
      ? { status: 'ended', message: TERMINATED_TEXT }
      : { status: 'never-started', message: NEVER_STARTED_TEXT }
    ), seenScene ? TERMINAL_ESCALATION_MS : CONNECT_ESCALATION_MS);
  }

  function dial() {
    const dispose = open((event) => {
      if (close !== dispose) return;
      switch (event.status) {
        case 'connected':
          if (seenScene) return;
          break;
        case 'scene-ready':
          clearTimeout(deadline);
          deadline = undefined;
          seenScene = true;
          retries = 0;
          break;
        case 'stalled':
          armDeadline();
          break;
        case 'auth-rejected':
          return finish(event);
        case 'error':
        case 'disconnected':
          armDeadline();
          disconnect();
          if (retries < MAX_RECONNECTS) {
            retries++;
            retry = setTimeout(dial, RECONNECT_DELAY_MS);
            publish({ status: 'disconnected', message: 'stream stopped -- reconnecting...' });
          } else {
            publish({ status: 'disconnected', message: 'Reconnect attempts exhausted.' });
          }
          return;
      }
      publish(event);
    });
    close = dispose;
    if (!seenScene) publish({ status: 'connecting' });
  }

  armDeadline();
  dial();
  return stop;
}
