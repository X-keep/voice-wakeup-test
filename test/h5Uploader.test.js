'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const http = require('http');

const { createH5Uploader } = require('../src/services/h5Uploader');

function startServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function getPort(server) {
  return server.address().port;
}

test('postJson：POST JSON 到本地服务，返回状态码与响应体', async () => {
  let received = null;
  const server = await startServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      received = { method: req.method, headers: req.headers, body: Buffer.concat(chunks).toString('utf8') };
      res.setHeader('Content-Type', 'application/json');
      res.end('{"ok":true}');
    });
  });
  try {
    const uploader = createH5Uploader();
    const { status, body } = await uploader.postJson(
      `http://127.0.0.1:${getPort(server)}/api/upload`,
      { record_id: 1 },
      {}
    );
    assert.strictEqual(status, 200);
    assert.strictEqual(body, '{"ok":true}');
    assert.strictEqual(received.method, 'POST');
    assert.ok(received.headers['content-type'].includes('application/json'));
    assert.deepStrictEqual(JSON.parse(received.body), { record_id: 1 });
  } finally {
    server.close();
  }
});

test('postJson：bearer 鉴权头正确携带', async () => {
  let authHeader = null;
  const server = await startServer((req, res) => {
    authHeader = req.headers.authorization;
    res.end('ok');
  });
  try {
    const uploader = createH5Uploader();
    await uploader.postJson(`http://127.0.0.1:${getPort(server)}/upload`, {}, { auth: { type: 'bearer', token: 'abc123' } });
    assert.strictEqual(authHeader, 'Bearer abc123');
  } finally {
    server.close();
  }
});

test('postJson：非 2xx 状态不抛错，由调用方判断', async () => {
  const server = await startServer((req, res) => {
    res.statusCode = 503;
    res.end('unavailable');
  });
  try {
    const uploader = createH5Uploader();
    const { status, body } = await uploader.postJson(`http://127.0.0.1:${getPort(server)}/upload`, {});
    assert.strictEqual(status, 503);
    assert.strictEqual(body, 'unavailable');
  } finally {
    server.close();
  }
});

test('buildPayload：字段映射重命名 + 对象序列化', () => {
  const uploader = createH5Uploader();
  const record = {
    record_id: 42,
    voice_name: '标准女声',
    dispatch_json: { cmd: 'control' },
    device_frame: null,
    diff_summary: 'x:1 ≠ 2',
  };
  const payload = uploader.buildPayload(record, { record_id: 'id', voice_name: 'voice' });
  assert.strictEqual(payload.id, 42);
  assert.strictEqual(payload.voice, '标准女声');
  assert.strictEqual(payload.dispatch_json, '{"cmd":"control"}');
  assert.strictEqual(payload.device_frame, null);
  assert.strictEqual(payload.diff_summary, 'x:1 ≠ 2');
});

test('postJson：非法 URL 或非 http 协议报错', async () => {
  const uploader = createH5Uploader();
  await assert.rejects(uploader.postJson('not-a-url', {}));
  await assert.rejects(uploader.postJson('ftp://example.com/x', {}));
});
