'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { createCaseService } = require('../src/services/caseService');

function createFakeCaseRepo(seed = []) {
  const state = { cases: seed, nextId: seed.length + 1 };
  return {
    state,
    async findExistingPairs() {
      return state.cases.map((c) => ({ command_id: c.command_id, voice_id: c.voice_id }));
    },
    async insertCase(_conn, row) {
      if (state.cases.some((c) => c.command_id === row.commandId && c.voice_id === row.voiceId)) {
        const err = new Error('duplicate');
        err.number = 2627;
        throw err;
      }
      const c = {
        case_id: state.nextId++,
        command_id: row.commandId,
        voice_id: row.voiceId,
        device_id: row.deviceId || null,
        target_times: row.targetTimes,
        done_times: 0,
        status: 'PENDING',
        assignee_device: null,
        created_at: new Date(),
        updated_at: new Date(),
      };
      state.cases.push(c);
      return c.case_id;
    },
    async claimNext(_conn, deviceId) {
      const c = state.cases.find(
        (x) =>
          x.status !== 'DONE' &&
          x.done_times < x.target_times &&
          (x.device_id == null || x.device_id === deviceId)
      );
      if (!c) return null;
      c.status = 'RUNNING';
      c.assignee_device = deviceId;
      c.updated_at = new Date();
      return { ...c };
    },
    async getCaseWithDetails(_conn, caseId) {
      const c = state.cases.find((x) => x.case_id === caseId);
      if (!c) return null;
      return {
        ...c,
        protocol_id: 1,
        protocol_name: 'Combo 通信协议',
        protocol_version: 'v1.0',
        feature_name: '腰靠控制-打开',
        voice_name: '标准女声',
      };
    },
    async listCases(_conn, filters) {
      return state.cases.filter((c) => !filters.status || c.status === filters.status);
    },
    async recycleStale(_conn, staleBefore) {
      const hits = state.cases.filter((c) => c.status === 'RUNNING' && c.updated_at < staleBefore);
      hits.forEach((c) => {
        c.status = 'PENDING';
        c.assignee_device = null;
      });
      return { updated: hits.length };
    },
  };
}

test('用例生成：2 条指令 × 2 个音色 = 4 个用例，默认目标 5 次', async () => {
  const repo = createFakeCaseRepo();
  const service = createCaseService({ repo });
  const result = await service.generate(null, {
    commandIds: [1, 2],
    voiceIds: [10, 11],
  });
  assert.strictEqual(result.errors.length, 0);
  assert.strictEqual(result.created.length, 4);
  assert.strictEqual(result.skipped.length, 0);
  assert.ok(repo.state.cases.every((c) => c.target_times === 5));
});

test('用例生成：已存在的组合跳过，不重复创建', async () => {
  const existing = {
    case_id: 1,
    command_id: 1,
    voice_id: 10,
    device_id: null,
    target_times: 5,
    done_times: 0,
    status: 'PENDING',
  };
  const repo = createFakeCaseRepo([existing]);
  const service = createCaseService({ repo });
  const result = await service.generate(null, { commandIds: [1, 2], voiceIds: [10] });
  assert.strictEqual(result.created.length, 1);
  assert.strictEqual(result.skipped.length, 1);
});

test('用例生成：非法输入返回校验错误', async () => {
  const service = createCaseService({ repo: createFakeCaseRepo() });
  const result = await service.generate(null, { commandIds: [], voiceIds: [] });
  assert.ok(result.errors.length > 0);
  assert.strictEqual(result.created.length, 0);
});

test('任务领取：返回用例信息与第 N 次（done_times+1）', async () => {
  const repo = createFakeCaseRepo([
    {
      case_id: 1,
      command_id: 1,
      voice_id: 10,
      device_id: null,
      target_times: 5,
      done_times: 2,
      status: 'RUNNING',
    },
  ]);
  const service = createCaseService({ repo });
  const task = await service.getNext(null, 100);
  assert.ok(task);
  assert.strictEqual(task.caseId, 1);
  assert.strictEqual(task.attemptNo, 3);
  assert.strictEqual(task.voiceName, '标准女声');
});

test('任务领取：已完成用例不返回', async () => {
  const repo = createFakeCaseRepo([
    {
      case_id: 1,
      command_id: 1,
      voice_id: 10,
      device_id: null,
      target_times: 5,
      done_times: 5,
      status: 'DONE',
    },
  ]);
  const service = createCaseService({ repo });
  assert.strictEqual(await service.getNext(null, 100), null);
});

test('超时回收：RUNNING 且超时 → PENDING 并释放设备', async () => {
  const repo = createFakeCaseRepo([
    {
      case_id: 1,
      command_id: 1,
      voice_id: 10,
      device_id: null,
      target_times: 5,
      done_times: 0,
      status: 'RUNNING',
      assignee_device: 100,
      updated_at: new Date(Date.now() - 60 * 60 * 1000),
    },
  ]);
  const service = createCaseService({ repo });
  const count = await service.recycleStale(null, new Date(Date.now() - 1000));
  assert.strictEqual(count, 1);
  assert.strictEqual(repo.state.cases[0].status, 'PENDING');
  assert.strictEqual(repo.state.cases[0].assignee_device, null);
});
