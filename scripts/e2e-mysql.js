'use strict';

/**
 * MySQL 端到端自检脚本（需要已执行 npm run init-db && npm run seed）
 * 用法：node scripts/e2e-mysql.js
 *
 * 修复说明（D-01）：
 * - 每次上报使用随机 UUID requestId，可重复执行，不再与历史记录碰撞；
 * - 上报次数从服务端返回的 task.attemptNo 开始，直到 targetTimes，不再固定 1..5；
 * - 无可领取用例时自动创建专用用例（新增 E2E 音色），保证每次运行都有任务；
 * - 关键步骤带状态断言，失败立即报错并输出具体响应。
 */

require('dotenv').config();

const { randomUUID } = require('crypto');
const request = require('supertest');
const { getPool } = require('../src/db');
const { buildServices } = require('../src/services');
const { createApp } = require('../src/app');
const { buildFrame } = require('../src/services/compareEngine');

async function main() {
  const db = await getPool();
  const services = buildServices();
  const app = createApp({ db, services });
  const out = [];
  const step = (name, res, extra) => out.push({ name, status: res.status, extra });

  const expectStatus = (res, expected, name) => {
    if (res.status !== expected) {
      throw new Error(
        `${name} 期望状态 ${expected}，实际 ${res.status}：${JSON.stringify(res.body).slice(0, 300)}`
      );
    }
  };

  // ---- 登录 ----
  const login = await request(app)
    .post('/api/auth/login')
    .send({ username: '123456', password: '123456' });
  expectStatus(login, 200, '登录');
  const token = login.body.token;
  const auth = { Authorization: `Bearer ${token}` };
  step('登录', login);

  // ---- 协议列表：无令牌应 401，管理端应 200 ----
  const noAuth = await request(app).get('/api/protocols');
  expectStatus(noAuth, 401, '协议列表(无令牌)');
  step('协议列表(无令牌)', noAuth);
  const protocols = await request(app).get('/api/protocols').set(auth);
  expectStatus(protocols, 200, '协议列表(管理端)');
  step('协议列表(管理端)', protocols, `协议数=${protocols.body.length}`);
  if (!Array.isArray(protocols.body) || protocols.body.length === 0) {
    throw new Error('协议列表为空：请先执行 npm run init-db && npm run seed');
  }

  // ---- 领取任务：无 Key 应 401 ----
  const noKey = await request(app).get('/api/test-cases/next');
  expectStatus(noKey, 401, '领取任务(无Key)');
  step('领取任务(无Key)', noKey);

  // ---- 领取任务；无可领取用例时自动创建专用用例 ----
  let taskRes = await request(app)
    .get('/api/test-cases/next')
    .set({ Authorization: 'Bearer dev-key-sofa-01' });
  if (taskRes.status === 204) {
    console.log('无可领取用例，自动创建专用用例（新增 E2E 音色）...');
    const commands = await request(app).get('/api/commands').set(auth);
    expectStatus(commands, 200, '指令列表');
    if (!Array.isArray(commands.body) || commands.body.length === 0) {
      throw new Error('指令列表为空：请先执行 npm run seed');
    }
    const voiceRes = await request(app)
      .post('/api/voices')
      .set(auth)
      .send({ voiceName: `E2E-${Date.now()}`, engine: 'E2E', params: { note: 'e2e self-check only' } });
    expectStatus(voiceRes, 201, '创建E2E音色');
    const genRes = await request(app)
      .post('/api/test-cases')
      .set(auth)
      .send({ commandIds: [commands.body[0].command_id], voiceIds: [voiceRes.body.voiceId] });
    expectStatus(genRes, 201, '生成E2E用例');
    if (!genRes.body.created || genRes.body.created.length === 0) {
      throw new Error(`生成E2E用例失败：${JSON.stringify(genRes.body)}`);
    }
    step('自动创建E2E用例', genRes, `case=${genRes.body.created[0].caseId}`);
    taskRes = await request(app)
      .get('/api/test-cases/next')
      .set({ Authorization: 'Bearer dev-key-sofa-01' });
  }
  expectStatus(taskRes, 200, '领取任务(终端)');
  const task = taskRes.body;
  step('领取任务(终端)', taskRes, `case=${task.caseId} 第${task.attemptNo}次 音色=${task.voiceName}`);

  // ---- 读取规则并按顺序上报 task.attemptNo ~ targetTimes ----
  const [rows] = await db.query(
    'SELECT pc.rule_json FROM test_case tc JOIN protocol_command pc ON tc.command_id = pc.command_id WHERE tc.case_id = ?',
    [task.caseId]
  );
  if (!rows.length) throw new Error(`用例 ${task.caseId} 缺少指令规则`);
  const rule = JSON.parse(rows[0].rule_json);

  const submitted = [];
  for (let i = task.attemptNo; i <= task.targetTimes; i += 1) {
    const payload = {
      requestId: randomUUID(),
      caseId: task.caseId,
      attemptNo: i,
      wakeResult: 'SUCCESS',
      wakeTimeMs: 600 + i * 50,
      dispatchJson: { cmd: 'control', payload: { feature: rule.feature, action: rule.action } },
      deviceFrame: buildFrame({ rule, seq: i }),
      tester: '张三',
    };
    const res = await request(app)
      .post('/api/records')
      .set({ Authorization: 'Bearer dev-key-sofa-01' })
      .send(payload);
    expectStatus(res, 201, `上报第${i}次`);
    if (res.body.duplicate) {
      throw new Error(`上报第${i}次被判定为重复（不应发生）：requestId=${payload.requestId}`);
    }
    submitted.push({ payload });
    step(`上报第${i}次`, res, `compare=${res.body.record && res.body.record.compare_result}`);
  }

  // ---- 幂等重传：同一 requestId 同一内容应返回原记录且不重复计数 ----
  const first = submitted[0].payload;
  const dup = await request(app)
    .post('/api/records')
    .set({ Authorization: 'Bearer dev-key-sofa-01' })
    .send(first);
  expectStatus(dup, 200, '幂等重传(同一requestId)');
  if (!dup.body.duplicate) throw new Error('幂等重传应返回 duplicate=true');
  step('幂等重传(同一requestId)', dup, `duplicate=${dup.body.duplicate}`);

  // ---- D-02：同一 requestId 但次数不同 → 409 ----
  const mismatch = await request(app)
    .post('/api/records')
    .set({ Authorization: 'Bearer dev-key-sofa-01' })
    .send({ ...first, attemptNo: first.attemptNo + 1 });
  expectStatus(mismatch, 409, 'requestId跨次数复用');
  step('requestId跨次数复用(应409)', mismatch, mismatch.body.error);

  // ---- 用例详情：应 DONE 且完成 targetTimes 并生成汇总 ----
  const detail = await request(app).get(`/api/test-cases/${task.caseId}`).set(auth);
  expectStatus(detail, 200, '用例详情');
  if (detail.body.status !== 'DONE' || detail.body.done_times < detail.body.target_times) {
    throw new Error(
      `用例未按预期完成：status=${detail.body.status} done=${detail.body.done_times}/${detail.body.target_times}`
    );
  }
  let detailExtra = `status=${detail.body.status} done=${detail.body.done_times}/${detail.body.target_times}`;
  if (detail.body.summary) {
    detailExtra += ` 汇总=(${detail.body.summary.total}次 成功${detail.body.summary.success_count} 通过${detail.body.summary.compare_pass_count})`;
  }
  step('用例详情', detail, detailExtra);

  // ---- 记录列表与详情 ----
  const records = await request(app).get(`/api/records?caseId=${task.caseId}`).set(auth);
  expectStatus(records, 200, '记录列表');
  if (!Array.isArray(records.body) || records.body.length === 0 || !records.body[0].record_id) {
    throw new Error(`记录列表为空或缺少 record_id：${JSON.stringify(records.body).slice(0, 300)}`);
  }
  step('记录列表', records, `条数=${records.body.length}`);
  const recDetail = await request(app).get(`/api/records/${records.body[0].record_id}`).set(auth);
  expectStatus(recDetail, 200, '记录详情');
  step('记录详情', recDetail, `compareDetails=${recDetail.body.compareDetails.length}条`);

  // ---- 统计（按协议） ----
  const stats = await request(app).get('/api/statistics?group=protocol').set(auth);
  expectStatus(stats, 200, '统计(按协议)');
  const s = stats.body.find((x) => x.id === 1);
  step(
    '统计(按协议)',
    stats,
    `成功率=${s && s.successRate} 通过率=${s && s.comparePassRate} 平均耗时=${s && s.avgWakeTimeMs}`
  );

  // ---- CSV 导出：UTF-8 BOM ----
  const csv = await request(app).get('/api/records/export.csv').set(auth);
  expectStatus(csv, 200, 'CSV导出');
  const csvText = csv.text || '';
  step(
    'CSV导出',
    csv,
    `BOM=${csvText.charCodeAt(0) === 0xfeff} 行数=${csvText.trim().split('\n').length}`
  );

  // ---- 非法 requestId → 422 ----
  const bad = await request(app)
    .post('/api/records')
    .set({ Authorization: 'Bearer dev-key-sofa-01' })
    .send({ requestId: 'not-a-uuid', caseId: task.caseId, attemptNo: 1, wakeResult: 'SUCCESS' });
  expectStatus(bad, 422, '非法requestId');
  step('非法requestId', bad);

  for (const r of out) console.log(JSON.stringify(r));
  await db.end();
  console.log('E2E 通过：全部步骤状态符合预期。');
}

main().catch((err) => {
  console.error('端到端失败:', err.stack || err.message);
  process.exit(1);
});