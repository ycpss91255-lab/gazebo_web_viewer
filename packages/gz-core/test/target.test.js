import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTarget, describeError } from '../src/target.js';

test('builds the default and configured WebSocket targets', () => {
  assert.deepEqual(buildTarget(), { url: 'ws://127.0.0.1:9002', authKey: undefined });
  assert.deepEqual(buildTarget({ host: 'gz.example.net', port: '65535', authKey: 'a._~-0' }), {
    url: 'ws://gz.example.net:65535',
    authKey: 'a._~-0',
  });
});

test('rejects invalid ports, hosts and authentication keys', () => {
  for (const port of ['', '01', '0', '65536', '9002\n', '1e3', '1.5']) {
    assert.throws(() => buildTarget({ port }), /port/);
  }
  for (const host of ['', 'ws://localhost', 'localhost/path', 'localhost\n', 'foo bar']) {
    assert.throws(() => buildTarget({ host }), /host/);
  }
  assert.throws(() => buildTarget({ authKey: 'one,two' }), /auth key/);
});

test('describes exceptions and opaque WebSocket failures', () => {
  assert.equal(describeError(new Error('WebGL unavailable')), 'WebGL unavailable');
  assert.equal(describeError({ type: 'error' }), 'Could not connect to the Gazebo WebSocket server');
});
