// Watch only scene and pose activity. An open socket can outlive the producer.
export function watchUpdates(publish) {
  let stall;
  let end;
  let stalled = false;

  function dispose() {
    clearTimeout(stall);
    clearTimeout(end);
  }

  return {
    update() {
      dispose();
      if (stalled) {
        stalled = false;
        publish('scene-ready');
      }
      stall = setTimeout(() => {
        stalled = true;
        publish('stalled');
      }, 5000);
      end = setTimeout(() => publish('ended'), 15000);
    },
    dispose,
  };
}
