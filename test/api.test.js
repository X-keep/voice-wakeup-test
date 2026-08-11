'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { PassThrough } = require('stream');
const request = require('supertest');

const { createApp } = require('../src/app');
const config = require('../src/config');

const testConfig = {
  ...config,
  auth: {
    ...config.auth,
    adminUser: 'admin',
    adminPassword: 'admin123',
    adminJwtSecret: 'test-secret',
  },
};

function emptyStream() {
  const p = new PassThrough();
  p.end();
  return p;
}

function stubServices(overrides = {}) {
  return {
    protocols: {
      listProtocols: async () => [{ protocol_id: 1, name: 'Combo 通信协议' }],
      importRulesToDb: async () => ({ ok: true, imported: 5 }),
      listCommands: async () => [],
      addCommand: async () => ({ ok: true }),
    },
    voices: {
      listVoices: async () => [],
      addVoice: async () => ({ voiceId: 1 }),
      updateActive: async (db, voiceId, active) => ({ voiceId, active }),
    },
    cases: {
      list: async () => [],
      generate: async () => ({ created: [], skipped: [], errors: [] }),
      getNext: async () => null,
      getDetail: async () => null,
      recycleStale: async () => 0,
    },
    records: {
      createRecord: async () => ({ duplicate: false, record: { record_id: 1 } }),
      listRecords: async () => [],
      getRecordDetail: async () => null,
    },
    summary: {
      refresh: async () => null,
      getSummary: async () => null,
    },
    statistics: {
      getStatistics: async () => [],
    },
    upload: {
      listUploads: async () => [],
      batchRetry: async () => [],
      retryRecord: async () => ({ ok: true }),
    },
    csv: {
      createCsvStream: () => emptyStream(),
    },
    ...overrides,
  };
}

function createFakeDeviceDb() {
  return {
    async query() {
      return [[{ device_id: 1, device_name: 'SOFA-01', active: 1 }]];
    },
  };
}

test('健康检查与 404', async () => {
  const app = createApp({ config: testConfig, services: stubServices() });
  const res = await request(app).get('/api/health');
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.ok, true);
  const missing = await request(app).get('/api/nope');
  assert.strictEqual(missing.status, 404);
});

test('管理端：未带令牌访问受保护接口 → 401', async () => {
  const app = createApp({ config: testConfig, services: stubServices() });
  const res = await request(app).get('/api/protocols');
  assert.strictEqual(res.status, 401);
});

test('管理端：登录后携带令牌可访问接口', async () => {
  const app = createApp({ config: testConfig, services: stubServices() });
  const login = await request(app)
    .post('/api/auth/login')
    .send({ username: 'admin', password: 'admin123' });
  assert.strictEqual(login.status, 200);
  assert.ok(login.body.token);
  const res = await request(app)
    .get('/api/protocols')
    .set('Authorization', `Bearer ${login.body.token}`);
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body[0].name, 'Combo 通信协议');
});

test('管理端：密码错误 → 401', async () => {
  const app = createApp({ config: testConfig, services: stubServices() });
  const res = await request(app)
    .post('/api/auth/login')
    .send({ username: 'admin', password: 'wrong' });
  assert.strictEqual(res.status, 401);
});

test('终端：缺少 API Key 领取任务 → 401', async () => {
  const app = createApp({ config: testConfig, services: stubServices() });
  const res = await request(app).get('/api/test-cases/next');
  assert.strictEqual(res.status, 401);
});

test('终端：合法 API Key 领取任务（无任务 → 204）', async () => {
  const app = createApp({
    config: testConfig,
    services: stubServices(),
    db: createFakeDeviceDb(),
  });
  const res = await request(app)
    .get('/api/test-cases/next')
    .set('Authorization', 'Bearer dev-key-sofa-01');
  assert.strictEqual(res.status, 204);
});

test('终端：合法 API Key 上报 → 201', async () => {
  const app = createApp({
    config: testConfig,
    services: stubServices(),
    db: createFakeDeviceDb(),
  });
  const res = await request(app)
    .post('/api/records')
    .set('Authorization', 'Bearer dev-key-sofa-01')
    .send({
      requestId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      caseId: 1,
      attemptNo: 1,
      wakeResult: 'SUCCESS',
    });
  assert.strictEqual(res.status, 201);
  assert.strictEqual(res.body.record.record_id, 1);
});

test('CSV 导出：需管理员令牌，成功返回 CSV 内容类型', async () => {
  const app = createApp({ config: testConfig, services: stubServices() });
  const noAuth = await request(app).get('/api/records/export.csv');
  assert.strictEqual(noAuth.status, 401);
  const login = await request(app)
    .post('/api/auth/login')
    .send({ username: 'admin', password: 'admin123' });
  const res = await request(app)
    .get('/api/records/export.csv')
    .set('Authorization', `Bearer ${login.body.token}`);
  assert.strictEqual(res.status, 200);
  assert.ok(res.headers['content-type'].includes('text/csv'));
});

test('错误处理：服务抛 422 业务错误返回 JSON', async () => {
  const services = stubServices({
    voices: {
      listVoices: async () => [],
      addVoice: async () => {
        const err = new Error('voiceName 必填');
        err.status = 422;
        throw err;
      },
    },
  });
  const app = createApp({ config: testConfig, services });
  const login = await request(app)
    .post('/api/auth/login')
    .send({ username: 'admin', password: 'admin123' });
  const res = await request(app)
    .post('/api/voices')
    .set('Authorization', `Bearer ${login.body.token}`)
    .send({});
  assert.strictEqual(res.status, 422);
  assert.strictEqual(res.body.error, 'voiceName 必填');
});

test('音色启停：PATCH /api/voices/:id 需要管理员令牌', async () => {
  const app = createApp({ config: testConfig, services: stubServices() });
  const noAuth = await request(app).patch('/api/voices/1').send({ active: false });
  assert.strictEqual(noAuth.status, 401);

  const login = await request(app)
    .post('/api/auth/login')
    .send({ username: 'admin', password: 'admin123' });
  const res = await request(app)
    .patch('/api/voices/1')
    .set('Authorization', `Bearer ${login.body.token}`)
    .send({ active: false });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.active, false);
});

test('音色启停：音色不存在 → 404', async () => {
  const services = stubServices({
    voices: {
      listVoices: async () => [],
      addVoice: async () => ({ voiceId: 1 }),
      updateActive: async () => null,
    },
  });
  const app = createApp({ config: testConfig, services });
  const login = await request(app)
    .post('/api/auth/login')
    .send({ username: 'admin', password: 'admin123' });
  const res = await request(app)
    .patch('/api/voices/999')
    .set('Authorization', `Bearer ${login.body.token}`)
    .send({ active: true });
  assert.strictEqual(res.status, 404);
});

test('管理端 Web 界面：静态页面可访问', async () => {
  const app = createApp({ config: testConfig, services: stubServices() });
  const index = await request(app).get('/');
  assert.strictEqual(index.status, 200);
  assert.ok(index.text.includes('AI 语音唤醒测试系统'));
  assert.ok(index.headers['content-type'].includes('text/html'));
  const js = await request(app).get('/app.js');
  assert.strictEqual(js.status, 200);
  assert.ok(js.text.includes('renderDashboard'));
});
