'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const { createRecordService } = require('../src/services/recordService');
const { compare, buildFrame } = require('../src/services/compareEngine');

const sample = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'scripts', 'sample-rules.json'), 'utf8')
);
const rule = sample.commands.find((c) => c.cmdCode === 'power-on');

function makeCase(overrides = {}) {
  return {
    case_id: 1,
    target_times: 5,
    done_times: 0,
    status: 'PENDING',
    command_id: 1,
    voice_id: 10,
    rule_json: JSON.stringify(rule),
    ...overrides,
  };
}

function createFakeRecordRepo(seedCase) {
  const state = {
    case: seedCase || makeCase(),
    records: [],
    details: [],
    nextRecordId: 1,
  };
  return {
    state,
    async findByRequestId(_conn, requestId) {
      return state.records.find((r) => r.request_id === requestId) || null;
    },
    async getCaseForReport(_conn, caseId) {
      return state.case && state.case.case_id === caseId ? state.case : null;
    },
    async insertRecord(_conn, fields) {
      const dup = state.records.find(
        (r) => r.case_id === fields.caseId && r.attempt_no === fields.attemptNo
      );
      if (dup) {
        const err = new Error('unique constraint');
        err.number = 2627;
        throw err;
      }
      const rec = {
        record_id: state.nextRecordId++,
        request_id: fields.requestId,
        case_id: fields.caseId,
        attempt_no: fields.attemptNo,
        device_id: fields.deviceId,
        tester: fields.tester,
        wake_result: fields.wakeResult,
        wake_time_ms: fields.wakeTimeMs,
        dispatch_json: fields.dispatchJson,
        device_frame: fields.deviceFrame,
        compare_result: fields.compareResult,
        raw_log: fields.rawLog,
      };
      state.records.push(rec);
      return rec.record_id;
    },
    async insertCompareDetails(_conn, recordId, details) {
      details.forEach((d) => state.details.push({ ...d, record_id: recordId }));
    },
    async incrementProgress(_conn, caseId) {
      state.case.done_times += 1;
      return { done_times: state.case.done_times, target_times: state.case.target_times };
    },
    async markDone(_conn, caseId) {
      state.case.status = 'DONE';
    },
    async getRecord(_conn, recordId) {
      const r = state.records.find((x) => x.record_id === recordId);
      return r ? { ...r, voice_name: '标准女声', protocol_name: 'Combo 通信协议' } : null;
    },
  };
}

function makeService(fakeRepo, opts = {}) {
  const summary = {
    refresh: async (_conn, caseId) => ({ caseId, refreshed: true }),
  };
  const upload = {
    enqueued: [],
    enqueueBestEffort: async (_db, recordId) => {
      upload.enqueued.push(recordId);
      return null;
    },
  };
  const service = createRecordService({
    repo: fakeRepo,
    compare: opts.compare || compare,
    summaryService: summary,
    uploadService: upload,
    transaction: async (_conn, fn) => fn(_conn),
  });
  return { service, summary, upload };
}

const validPayload = (overrides = {}) => ({
  requestId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  caseId: 1,
  attemptNo: 1,
  wakeResult: 'SUCCESS',
  wakeTimeMs: 812,
  dispatchJson: { cmd: 'control', payload: { feature: 'power', action: 'on' } },
  deviceFrame: buildFrame({ rule, seq: 3 }),
  tester: '张三',
  ...overrides,
});

const device = { device_id: 1, device_name: 'SOFA-01' };

test('上报成功：入库并返回记录，比对 PASS', async () => {
  const fakeRepo = createFakeRecordRepo();
  const { service, upload } = makeService(fakeRepo);
  const result = await service.createRecord(null, validPayload(), device);
  assert.strictEqual(result.duplicate, false);
  assert.strictEqual(result.record.compare_result, 'PASS');
  assert.strictEqual(fakeRepo.state.records.length, 1);
  assert.deepStrictEqual(fakeRepo.state.details, []);
  assert.strictEqual(upload.enqueued.length, 1, '事务提交后应触发 H5 上传');
});

test('幂等：相同 requestId 重复上报返回原记录，不重复计数', async () => {
  const fakeRepo = createFakeRecordRepo();
  const { service } = makeService(fakeRepo);
  const first = await service.createRecord(null, validPayload(), device);
  const second = await service.createRecord(null, validPayload(), device);
  assert.strictEqual(first.duplicate, false);
  assert.strictEqual(second.duplicate, true);
  assert.strictEqual(second.record.record_id, first.record.record_id);
  assert.strictEqual(fakeRepo.state.records.length, 1);
  assert.strictEqual(fakeRepo.state.case.done_times, 1);
});

test('非法帧：比对 FAIL，差异明细入库', async () => {
  const fakeRepo = createFakeRecordRepo();
  const { service } = makeService(fakeRepo);
  const frame = buildFrame({ rule, seq: 1 });
  const badFrame = `${frame} 00`; // 帧长不符
  const result = await service.createRecord(null, validPayload({ deviceFrame: badFrame }), device);
  assert.strictEqual(result.record.compare_result, 'FAIL');
  assert.ok(fakeRepo.state.details.length > 0);
  assert.ok(fakeRepo.state.details.some((d) => d.layer === 'L3'));
});

test('D-03：attemptNo 必须为下一未执行次数（跳号/重号）→ 422', async () => {
  const fakeRepo = createFakeRecordRepo();
  const { service } = makeService(fakeRepo);
  // 尚未执行第 1 次，直接上报第 2 次 → 跳号
  await assert.rejects(
    service.createRecord(null, validPayload({ attemptNo: 2 }), device),
    (err) => err.status === 422 && /第 1 次/.test(err.message)
  );
  // 完成第 1 次后，再用新 requestId 上报第 1 次 → 重号
  await service.createRecord(null, validPayload(), device);
  await assert.rejects(
    service.createRecord(
      null,
      validPayload({ requestId: 'bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee' }),
      device
    ),
    (err) => err.status === 422 && /第 2 次/.test(err.message)
  );
});

test('D-02：同一 requestId 复用于其他用例/次数/设备 → 409 幂等冲突', async () => {
  const fakeRepo = createFakeRecordRepo();
  const { service } = makeService(fakeRepo);
  await service.createRecord(null, validPayload(), device);
  // 其他用例
  await assert.rejects(
    service.createRecord(null, validPayload({ caseId: 2 }), device),
    (err) => err.status === 409 && /requestId/.test(err.message)
  );
  // 其他次数
  await assert.rejects(
    service.createRecord(null, validPayload({ attemptNo: 2 }), device),
    (err) => err.status === 409 && /requestId/.test(err.message)
  );
  // 其他设备
  await assert.rejects(
    service.createRecord(null, validPayload(), { device_id: 2, device_name: 'SOFA-02' }),
    (err) => err.status === 409 && /requestId/.test(err.message)
  );
});

test('凑满 5 次 → 状态 DONE 并生成汇总', async () => {
  const fakeRepo = createFakeRecordRepo(makeCase({ target_times: 5 }));
  const { service, summary } = makeService(fakeRepo);
  let refreshed = false;
  summary.refresh = async (_conn, caseId) => {
    refreshed = true;
    return { caseId };
  };
  for (let i = 1; i <= 5; i += 1) {
    await service.createRecord(
      null,
      validPayload({
        requestId: `aaaaaaaa-bbbb-cccc-dddd-${String(i).padStart(12, '0')}`,
        attemptNo: i,
      }),
      device
    );
  }
  assert.strictEqual(fakeRepo.state.case.status, 'DONE');
  assert.strictEqual(fakeRepo.state.case.done_times, 5);
  assert.strictEqual(refreshed, true);
});

test('已完成用例拒绝新上报 → 409', async () => {
  const fakeRepo = createFakeRecordRepo(makeCase({ status: 'DONE', done_times: 5 }));
  const { service } = makeService(fakeRepo);
  await assert.rejects(
    service.createRecord(null, validPayload(), device),
    (err) => err.status === 409
  );
});

test('校验失败：缺少 UUID / 非法 wakeResult → 422', async () => {
  const fakeRepo = createFakeRecordRepo();
  const { service } = makeService(fakeRepo);
  await assert.rejects(
    service.createRecord(null, validPayload({ requestId: 'not-a-uuid' }), device),
    (err) => err.status === 422
  );
  await assert.rejects(
    service.createRecord(null, validPayload({ wakeResult: 'UNKNOWN' }), device),
    (err) => err.status === 422
  );
});
