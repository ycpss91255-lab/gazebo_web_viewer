/**
 * @param {{ host?: string, port?: string, authKey?: string }} [target]
 */
export function buildTarget({ host = '127.0.0.1', port = '9002', authKey = '' } = {}) {
  if (!/^[A-Za-z0-9.-]+$/.test(host) || /[^A-Za-z0-9.-]/.test(host)) {
    throw new Error('Invalid WebSocket host');
  }
  if (!/^[1-9][0-9]{0,4}$/.test(port) || /[^0-9]/.test(port) || Number(port) > 65535) {
    throw new Error('Invalid WebSocket port');
  }
  if (/[^A-Za-z0-9._~-]/.test(authKey)) {
    throw new Error('Invalid WebSocket auth key');
  }
  return { url: `ws://${host}:${port}`, authKey: authKey || undefined };
}

/** @param {unknown} error */
export function describeError(error) {
  return error instanceof Error && error.message
    ? error.message
    : 'Could not connect to the Gazebo WebSocket server';
}

// gz-launch sends a binary frame containing this exact token before protobuf negotiation.
export async function isAuthRejection(data) {
  return data instanceof Blob && data.size === 7 && await data.text() === 'invalid';
}
