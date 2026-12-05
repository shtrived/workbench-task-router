'use strict';

const http = require('node:http');

function endpoint(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Use an HTTP loopback endpoint ending in /v1.'); }
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      || url.username || url.password || url.search || url.hash || !/^\/v1\/?$/.test(url.pathname)) {
    throw new Error('The built-in model runner requires HTTP on loopback, with a /v1 endpoint.');
  }
  if (url.hostname === 'localhost') url.hostname = '127.0.0.1';
  url.pathname = '/v1/chat/completions';
  return url;
}

async function localAnswer(settings, task, signal) {
  const url = endpoint(settings.localEndpoint);
  const tokenName = settings.localKeyEnv;
  if (tokenName && (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(tokenName) || !process.env[tokenName])) {
    throw new Error('The configured local token environment variable is unavailable.');
  }
  const body = JSON.stringify({
    model: settings.localModel,
    messages: [{ role: 'system', content: 'Respond to the developer in text. You have no tools and cannot edit or inspect the workspace.' },
      { role: 'user', content: task }],
    max_tokens: 2048,
    stream: false
  });

  return new Promise((resolve, reject) => {
    const headers = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) };
    if (tokenName) headers.Authorization = `Bearer ${process.env[tokenName]}`;
    const request = http.request(url, { method: 'POST', headers, signal, agent: false }, response => {
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`Local endpoint answered HTTP ${response.statusCode}. Check the endpoint and model ID.`));
        return;
      }
      const chunks = [];
      let bytes = 0;
      response.on('error', reject);
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > 2 * 1024 * 1024) {
          request.destroy(new Error('The local model response exceeded 2 MB.'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => {
        try {
          const message = JSON.parse(Buffer.concat(chunks)).choices?.[0]?.message?.content;
          if (typeof message !== 'string' || !message.trim()) throw new Error();
          resolve(message);
        } catch { reject(new Error('The local endpoint returned no usable text.')); }
      });
    });
    request.setTimeout(180000, () => request.destroy(new Error('The local model request timed out.')));
    request.on('error', reject);
    request.end(body);
  });
}

module.exports = { endpoint, localAnswer };
