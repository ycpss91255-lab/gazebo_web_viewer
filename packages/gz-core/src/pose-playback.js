function interpolatePose(previous, next, fraction) {
  const from = previous.orientation;
  const to = next.orientation;
  const dot = from.x * to.x + from.y * to.y + from.z * to.z + from.w * to.w;
  const direction = dot < 0 ? -1 : 1;
  const x = from.x * (1 - fraction) + to.x * fraction * direction;
  const y = from.y * (1 - fraction) + to.y * fraction * direction;
  const z = from.z * (1 - fraction) + to.z * fraction * direction;
  const w = from.w * (1 - fraction) + to.w * fraction * direction;
  const length = Math.hypot(x, y, z, w);
  const position = {};
  for (const axis of ['x', 'y', 'z']) {
    position[axis] = previous.position[axis] + (next.position[axis] - previous.position[axis]) * fraction;
  }
  return { ...previous, position, orientation: { x: x / length, y: y / length, z: z / length, w: w / length } };
}

export function createPosePlayback(delayMs) {
  const queue = [];
  let start;

  return {
    push(message, now) {
      const stamp = message.header?.stamp;
      if (!stamp) return false;
      const time = Number(stamp.sec) * 1000 + stamp.nsec / 1e6;
      if (!Number.isFinite(time)) return false;
      if (time <= queue.at(-1)?.time) return true;
      start ??= { time, now };
      queue.push({ time, message });
      while (queue.length > 2 && queue[1].time < time - delayMs - 1000) queue.shift();
      return true;
    },
    sample(now) {
      if (!start) return undefined;
      const time = start.time + now - start.now - delayMs;
      if (time < queue[0].time) return undefined;
      while (queue.length > 1 && queue[1].time <= time) queue.shift();
      const [previous, next] = queue;
      if (!next || time === previous.time) return previous.message;
      const fraction = (time - previous.time) / (next.time - previous.time);
      const nextPoses = new Map(next.message.pose.map(pose => [pose.name, pose]));
      return {
        ...previous.message,
        pose: previous.message.pose.map(pose => {
          const target = nextPoses.get(pose.name);
          return target?.position && target.orientation && pose.position && pose.orientation
            ? interpolatePose(pose, target, fraction)
            : pose;
        }),
      };
    },
  };
}
