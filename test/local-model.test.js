'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { endpoint, localAnswer } = require('../local-model');

async function serverTest(handler, callback) {
  const server = createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = server.address().port;
    await callback({ localEndpoint: `http://127.0.0.1:${port}/v1`, localModel: 'synthetic' });
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}

test('loopback allowlist rejects remote, credentials, and vanity domains', () => {
  assert.equal(endpoint('http://localhost:11434/v1').href, 'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(endpoint('http://[::1]:8000/v1/').pathname, '/v1/chat/completions');
  for (const value of ['https://127.0.0.1/v1', 'http://10.0.0.2/v1', 'http://localhost.example.org/v1',
    'http://127.0.0.1:80@network.test/v1', 'http://a:b@localhost/v1', 'http://localhost/v1?access_token=key',
    'http://127.0.0.1/other']) assert.throws(() => endpoint(value), /loopback/);
});

test('the probe sends only the specified prompt and configured model', async () => {
  await serverTest(async (req, res) => {
    assert.equal(req.url, '/v1/chat/completions');
    assert.equal(req.method, 'POST');
    const buffers = [];
    for await (const buffer of req) buffers.push(buffer);
    const data = JSON.parse(Buffer.concat(buffers));
    assert.deepEqual(Object.keys(data).sort(), ['max_tokens', 'messages', 'model', 'stream']);
    assert.equal(data.model, 'synthetic');
    assert.equal(data.messages[1].content, 'A synthetic prompt');
    res.end(JSON.stringify({ choices: [{ message: { content: 'READY' } }] }));
  }, async settings => assert.equal(await localAnswer(settings, 'A synthetic prompt'), 'READY'));
});

test('redirects are rejected and never contacted', async () => {
  let calls = 0;
  await serverTest((req, res) => {
    calls++;
    res.writeHead(302, { Location: 'http://127.0.0.1:1/elsewhere' });
    res.end();
  }, async settings => assert.rejects(localAnswer(settings, 'Synthetic'), /HTTP 302/));
  assert.equal(calls, 1);
});

test('an abort cancels the loopback request', async () => {
  await serverTest((_req, _res) => {}, async settings => {
    const controller = new AbortController();
    const result = localAnswer(settings, 'Synthetic', controller.signal);
    controller.abort();
    await assert.rejects(result, { name: 'AbortError' });
  });
});

test('invalid text responses and a missing key do not silently succeed', async () => {
  await serverTest((_req, res) => res.end('{}'), async settings => {
    await assert.rejects(localAnswer(settings, 'Synthetic'), /no usable text/);
    await assert.rejects(localAnswer({ ...settings, localKeyEnv: 'WTR_MISSING_TEST_TOKEN' }, 'Synthetic'), /unavailable/);
  });
});
