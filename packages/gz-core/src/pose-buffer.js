export function bufferPoses(receive, schedule) {
  let pending;
  return (message) => {
    if (pending) {
      receive(pending);
    } else {
      schedule(() => {
        const latest = pending;
        pending = undefined;
        receive(latest);
      });
    }
    pending = message;
  };
}
