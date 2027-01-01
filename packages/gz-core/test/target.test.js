import assert from 'node:assert/strict';
import test from 'node:test';
import { describeError } from '../src/describeError.js';
import { buildTarget } from '../src/target.js';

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

test('preserves string and event details with a safe fallback', () => {
  assert.equal(describeError('Handshake failed'), 'Handshake failed');
  assert.equal(describeError(new Event('error')), 'WebSocket error');
  const close = new CloseEvent('close', { code: 1008, reason: 'Policy violation' });
  assert.equal(describeError(close), 'WebSocket closed (1008): Policy violation');
  assert.equal(describeError(new CloseEvent('close', { code: 1006 })), 'WebSocket closed (1006)');
  for (const value of [null, undefined, '', '  ', new Error(), { get message() { throw Error(); } }]) {
    assert.equal(describeError(value), 'Could not connect to the Gazebo WebSocket server');
  }
});
