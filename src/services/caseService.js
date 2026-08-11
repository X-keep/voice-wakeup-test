'use strict';

const caseRepo = require('../db/repos/caseRepo');
const recordRepo = require('../db/repos/recordRepo');
const summaryRepo = require('../db/repos/summaryRepo');

function createCaseService(deps = {}) {
  const repo = deps.repo || caseRepo;
  const records = deps.recordRepo || recordRepo;
  const summary = deps.summaryRepo || summaryRepo;

  function validateInput(input) {
    const errors = [];
    if (!Array.isArray(input.commandIds) || input.commandIds.length === 0) {
      errors.push('commandIds 不能为空');
    }
    if (!Array.isArray(input.voiceIds) || input.voiceIds.length === 0) {
      errors.push('voiceIds 不能为空');
    }
    if (
      input.targetTimes != null &&
      (!Number.isInteger(input.targetTimes) || input.targetTimes < 1 || input.targetTimes > 100)
    ) {
      errors.push('targetTimes 必须为 1-100 的整数');
    }
    return errors;
  }

  function buildCaseMatrix(input) {
    const targetTimes = input.targetTimes || 5;
    const rows = [];
    for (const commandId of input.commandIds) {
      for (const voiceId of input.voiceIds) {
        rows.push({ commandId, voiceId, deviceId: input.deviceId || null, targetTimes });
      }
    }
    return rows;
  }

  async function generate(db, input = {}) {
    const errors = validateInput(input);
    if (errors.length) return { created: [], skipped: [], errors };
    const rows = buildCaseMatrix(input);
    const existing = await repo.findExistingPairs(db, input.commandIds, input.voiceIds);
    const existingKeys = new Set(existing.map((r) => `${r.command_id}:${r.voice_id}`));
    const created = [];
    const skipped = [];
    for (const row of rows) {
      if (existingKeys.has(`${row.commandId}:${row.voiceId}`)) {
        skipped.push(row);
        continue;
      }
      try {
        const caseId = await repo.insertCase(db, row);
        created.push({ caseId, commandId: row.commandId, voiceId: row.voiceId });
      } catch (err) {
        if (err && (err.number === 2627 || err.number === 2601 || /duplicate/i.test(err.message || ''))) {
          skipped.push(row);
        } else {
          throw err;
        }
      }
    }
    return { created, skipped, errors };
  }

  async function getNext(db, deviceId) {
    const claimed = await repo.claimNext(db, deviceId);
    if (!claimed) return null;
    const detail = await repo.getCaseWithDetails(db, claimed.case_id);
    if (!detail) return null;
    return {
      caseId: detail.case_id,
      protocolId: detail.protocol_id,
      protocolName: detail.protocol_name,
      protocolVersion: detail.protocol_version,
      featureName: detail.feature_name,
      voiceId: detail.voice_id,
      voiceName: detail.voice_name,
      attemptNo: detail.done_times + 1,
      targetTimes: detail.target_times,
      deviceId: detail.device_id,
    };
  }

  async function list(db, filters = {}) {
    return repo.listCases(db, filters);
  }

  async function getDetail(db, caseId) {
    const detail = await repo.getCaseWithDetails(db, caseId);
    if (!detail) return null;
    const summaryRow = await summary.getSummary(db, caseId);
    const recentRecords = await records.listRecords(db, { caseId, limit: 20 });
    return { ...detail, summary: summaryRow, recentRecords };
  }

  async function getRuleJson(db, caseId) {
    const raw = await repo.getRule(db, caseId);
    if (raw == null) return null;
    try {
      return typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch (_) {
      return null;
    }
  }
  async function recycleStale(db, staleBefore) {
    const row = await repo.recycleStale(db, staleBefore);
    return row ? Number(row.updated || 0) : 0;
  }

  return { generate, getNext, list, getDetail, getRuleJson, recycleStale };
}

module.exports = { createCaseService };
