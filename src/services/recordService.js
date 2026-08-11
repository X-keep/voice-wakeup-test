'use strict';

const recordRepo = require('../db/repos/recordRepo');
const { createSummaryService } = require('./summaryService');
const { createUploadService } = require('./uploadService');
const { compare } = require('./compareEngine');
const dbModule = require('../db');

const VALID_WAKE_RESULTS = ['SUCCESS', 'FAIL'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function createRecordService(deps = {}) {
  const repo = deps.repo || recordRepo;
  const compareFn = deps.compare || compare;
  const summary = deps.summaryService || createSummaryService();
  const upload = deps.uploadService || createUploadService();
  const transaction = deps.transaction || dbModule.transaction;

  function validate(payload) {
    const errors = [];
    if (!payload || typeof payload !== 'object') return ['请求体必须是 JSON 对象'];
    if (!UUID_RE.test(payload.requestId || '')) errors.push('requestId 必须为 UUID');
    if (!Number.isInteger(payload.caseId) || payload.caseId < 1) errors.push('caseId 必须为正整数');
    if (!Number.isInteger(payload.attemptNo) || payload.attemptNo < 1) {
      errors.push('attemptNo 必须为正整数');
    }
    if (!VALID_WAKE_RESULTS.includes(payload.wakeResult)) {
      errors.push(`wakeResult 必须为 ${VALID_WAKE_RESULTS.join('/')}`);
    }
    if (payload.wakeTimeMs != null && (!Number.isInteger(payload.wakeTimeMs) || payload.wakeTimeMs < 0)) {
      errors.push('wakeTimeMs 必须为非负整数');
    }
    if (payload.dispatchJson != null && typeof payload.dispatchJson !== 'object') {
      errors.push('dispatchJson 必须为对象');
    }
    if (payload.deviceFrame != null && typeof payload.deviceFrame !== 'string') {
      errors.push('deviceFrame 必须为字符串');
    }
    if (payload.tester != null && (typeof payload.tester !== 'string' || payload.tester.length > 50)) {
      errors.push('tester 必须为不超过 50 字符的字符串');
    }
    return errors;
  }

  async function createRecord(db, payload, device, opts = {}) {
    const errors = validate(payload);
    if (errors.length) {
      const err = new Error(errors.join('; '));
      err.status = 422;
      throw err;
    }

    const result = await transaction(db, async (conn) => {
      const existing = await repo.findByRequestId(conn, payload.requestId);
      if (existing) {
        // D-02：幂等键必须与已存记录的身份一致，否则视为客户端误用 requestId
        const identityMatched =
          existing.case_id === payload.caseId &&
          existing.attempt_no === payload.attemptNo &&
          existing.device_id === device.device_id;
        if (!identityMatched) {
          const err = new Error(
            'requestId 已被其他用例/次数/设备使用（幂等键冲突），请使用新的 requestId 或原报文重试'
          );
          err.status = 409;
          throw err;
        }
        return { duplicate: true, record: existing };
      }

      const testCase = await repo.getCaseForReport(conn, payload.caseId);
      if (!testCase) {
        const err = new Error('用例不存在');
        err.status = 404;
        throw err;
      }
      if (testCase.status === 'DONE' || testCase.done_times >= testCase.target_times) {
        const err = new Error(
          `用例已完成（${testCase.done_times}/${testCase.target_times}），不再接受上报`
        );
        err.status = 409;
        throw err;
      }
      // D-03：新记录必须按任务领取返回的“第 N 次”顺序上报，禁止跳号/重号
      const expectedAttemptNo = testCase.done_times + 1;
      if (payload.attemptNo !== expectedAttemptNo) {
        const err = new Error(
          `attemptNo 必须为下一未执行次数（当前应上报第 ${expectedAttemptNo} 次）`
        );
        err.status = 422;
        throw err;
      }
      if (payload.attemptNo > testCase.target_times) {
        const err = new Error(`attemptNo 超出目标次数（最多 ${testCase.target_times}）`);
        err.status = 422;
        throw err;
      }

      const rule =
        typeof testCase.rule_json === 'string'
          ? JSON.parse(testCase.rule_json)
          : testCase.rule_json;
      let comparison;
      try {
        comparison = compareFn({
          dispatchJson: payload.dispatchJson || null,
          deviceFrame: payload.deviceFrame || null,
          rule,
        });
      } catch (err) {
        const e = new Error(`协议比对执行失败: ${err.message}`);
        e.status = 500;
        throw e;
      }

      let recordId;
      try {
        recordId = await repo.insertRecord(conn, {
          requestId: payload.requestId,
          caseId: payload.caseId,
          attemptNo: payload.attemptNo,
          deviceId: device.device_id,
          tester: payload.tester || null,
          wakeResult: payload.wakeResult,
          wakeTimeMs: payload.wakeTimeMs || null,
          dispatchJson: payload.dispatchJson != null ? JSON.stringify(payload.dispatchJson) : null,
          deviceFrame: payload.deviceFrame || null,
          compareResult: comparison.result,
          rawLog: payload.rawLog || null,
        });
      } catch (err) {
        if (err && (err.number === 2627 || err.number === 2601)) {
          const conflict = new Error('同一用例同一第 N 次已存在记录（请使用原 requestId 重试）');
          conflict.status = 409;
          throw conflict;
        }
        throw err;
      }

      if (comparison.details.length) {
        await repo.insertCompareDetails(conn, recordId, comparison.details);
      }

      const progress = await repo.incrementProgress(conn, payload.caseId);
      let summaryRow = null;
      if (progress && progress.done_times >= progress.target_times) {
        await repo.markDone(conn, payload.caseId);
        summaryRow = await summary.refresh(conn, payload.caseId);
      }

      const record = await repo.getRecord(conn, recordId);
      return { duplicate: false, record, summary: summaryRow };
    });

    // 事务提交后异步触发 H5 上传（尽力而为，失败走定时重试）
    if (!result.duplicate && opts.skipUpload !== true) {
      await upload.enqueueBestEffort(db, result.record.record_id);
    }
    return result;
  }

  async function listRecords(db, filters = {}) {
    return repo.listRecords(db, filters);
  }

  async function getRecordDetail(db, recordId) {
    const record = await repo.getRecord(db, recordId);
    if (!record) return null;
    const details = await repo.getCompareDetails(db, recordId);
    return { ...record, compareDetails: details };
  }

  return { createRecord, listRecords, getRecordDetail };
}

module.exports = { createRecordService };
