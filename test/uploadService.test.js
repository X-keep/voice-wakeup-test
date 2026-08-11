'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { createUploadService } = require('../src/services/uploadService');
const cryptoUtil = require('../src/services/cryptoUtil');

function makeUploadRow(overrides = {}) {
  return {
    upload_id: 1,
    record_id: 100,
    target: 'H5 平台',
    status: 'PENDING',
    retry_count: 0,
    target_url: 'https://h5.example.com/api/upload',
    target_enabled: 1,
    auth_config_encrypted: cryptoUtil.encrypt(
      JSON.stringify({ type: 'bearer', token: 'h5-token' }),
      ''
    ),
    field_mapping: null,
    diff_summary: null,
    record_id: 100,
    voice_name: '标准女声',
    ...overrides,
  };
}

function createFakeUploadRepo(rows = []) {
  const state = { uploads: rows, nextId: rows.length + 1 };
  return {
    state,
    async enqueue(_conn, recordId, target, maxRetries) {
      const active = state.uploads.find(
        (u) =>
          u.record_id === recordId &&
          u.target === target &&
          (u.status === 'PENDING' || u.status === 'FAILED') &&
          u.retry_count < maxRetries
      );
      if (active) return null;
      const u = {
        upload_id: state.nextId++,
        record_id: recordId,
        target,
        status: 'PENDING',
        retry_count: 0,
      };
      state.uploads.push(u);
      return u.upload_id;
    },
    async getUpload(_conn, uploadId) {
      return state.uploads.find((u) => u.upload_id === uploadId) || null;
    },
    async updateState(_conn, uploadId, patch) {
      const u = state.uploads.find((x) => x.upload_id === uploadId);
      if (u) {
        u.status = patch.status;
        u.response = patch.response;
        u.retry_count = patch.retryCount;
        u.next_retry_at = patch.nextRetryAt;
        u.uploaded_at = patch.uploadedAt;
      }
    },
    async listRetryable(_conn, opts) {
      return state.uploads
        .filter(
          (u) =>
            opts.statuses.includes(u.status) &&
            u.retry_count < opts.maxRetries &&
            (u.next_retry_at == null || u.next_retry_at <= opts.now)
        )
        .slice(0, opts.limit)
        .map((u) => ({ upload_id: u.upload_id, record_id: u.record_id, target: u.target, retry_count: u.retry_count }));
    },
    async resetForRetry(_conn, uploadId) {
      const u = state.uploads.find((x) => x.upload_id === uploadId);
      if (u) {
        u.status = 'PENDING';
        u.retry_count = 0;
        u.next_retry_at = null;
      }
    },
    async forceRetry(_conn, recordId, target, maxRetries) {
      const latest = state.uploads.find((u) => u.record_id === recordId);
      if (latest) {
        await this.resetForRetry(null, latest.upload_id);
        return latest.upload_id;
      }
      return this.enqueue(null, recordId, target, maxRetries);
    },
    async listUploads(_conn, filters) {
      return state.uploads.filter((u) => !filters.status || u.status === filters.status);
    },
  };
}

function makeConfig(overrides = {}) {
  return {
    h5: {
      enabled: true,
      maxRetries: 5,
      baseBackoffMs: 30000,
      timeoutMs: 10000,
      credKey: '',
      defaultTarget: 'H5 平台',
    },
    jobs: { uploadBatchSize: 20 },
    ...overrides,
  };
}

test('processUpload：2xx → SUCCESS 并记录上传时间', async () => {
  const repo = createFakeUploadRepo([makeUploadRow()]);
  const h5 = {
    buildPayload: (row) => ({ record_id: row.record_id }),
    postJson: async () => ({ status: 200, body: '{"ok":true}' }),
  };
  const service = createUploadService({ repo, h5Uploader: h5, config: makeConfig() });
  const result = await service.processUpload(null, 1);
  assert.strictEqual(result.ok, true);
  assert.strictEqual(repo.state.uploads[0].status, 'SUCCESS');
  assert.strictEqual(repo.state.uploads[0].retry_count, 1);
  assert.ok(repo.state.uploads[0].uploaded_at instanceof Date);
});

test('processUpload：5xx → FAILED，retry_count 增加并设置指数退避', async () => {
  const repo = createFakeUploadRepo([makeUploadRow()]);
  const h5 = {
    buildPayload: (row) => ({ record_id: row.record_id }),
    postJson: async () => ({ status: 503, body: 'unavailable' }),
  };
  const service = createUploadService({ repo, h5Uploader: h5, config: makeConfig() });
  const before = Date.now();
  const result = await service.processUpload(null, 1);
  assert.strictEqual(result.ok, false);
  const row = repo.state.uploads[0];
  assert.strictEqual(row.status, 'FAILED');
  assert.strictEqual(row.retry_count, 1);
  assert.ok(row.next_retry_at instanceof Date);
  const delay = row.next_retry_at.getTime() - before;
  assert.ok(delay >= 29000 && delay <= 32000, `退避应约 30s，实际 ${delay}ms`);
});

test('processUpload：目标未启用 → 跳过不改变状态', async () => {
  const repo = createFakeUploadRepo([makeUploadRow({ target_enabled: 0 })]);
  let called = false;
  const h5 = {
    buildPayload: (row) => ({ record_id: row.record_id }),
    postJson: async () => {
      called = true;
      return { status: 200, body: '' };
    },
  };
  const service = createUploadService({ repo, h5Uploader: h5, config: makeConfig() });
  const result = await service.processUpload(null, 1);
  assert.strictEqual(result.skipped, true);
  assert.strictEqual(called, false);
  assert.strictEqual(repo.state.uploads[0].status, 'PENDING');
});

test('enqueueBestEffort：H5 未启用时不入队', async () => {
  const repo = createFakeUploadRepo([]);
  const service = createUploadService({
    repo,
    h5Uploader: { buildPayload: () => ({}), postJson: async () => ({ status: 200, body: '' }) },
    config: makeConfig({ h5: { ...makeConfig().h5, enabled: false } }),
  });
  await service.enqueueBestEffort(null, 100);
  assert.strictEqual(repo.state.uploads.length, 0);
});

test('batchRetry：重置并重试 FAILED 记录', async () => {
  const repo = createFakeUploadRepo([
    makeUploadRow({ upload_id: 1, status: 'FAILED', retry_count: 3 }),
    makeUploadRow({ upload_id: 2, status: 'SUCCESS', retry_count: 1 }),
  ]);
  const h5 = {
    buildPayload: (row) => ({ record_id: row.record_id }),
    postJson: async () => ({ status: 200, body: '' }),
  };
  const service = createUploadService({ repo, h5Uploader: h5, config: makeConfig() });
  const results = await service.batchRetry(null, {});
  assert.strictEqual(results.length, 1);
  assert.strictEqual(results[0].uploadId, 1);
  assert.strictEqual(repo.state.uploads[0].status, 'SUCCESS');
  assert.strictEqual(repo.state.uploads[1].status, 'SUCCESS');
});
