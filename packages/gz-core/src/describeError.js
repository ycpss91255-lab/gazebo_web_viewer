const fallback = 'Could not connect to the Gazebo WebSocket server';

export function describeError(value) {
  try {
    if (typeof CloseEvent !== 'undefined' && value instanceof CloseEvent) {
      const reason = value.reason.trim();
      return `WebSocket closed (${value.code})${reason ? ': ' + reason : ''}`;
    }
    if (value instanceof Event) return `WebSocket ${value.type || 'error'}`;
    const message = typeof value === 'string' ? value : value?.message;
    if (typeof message === 'string' && message.trim()) return message.trim();
  } catch {
    return fallback;
  }
  return fallback;
}
