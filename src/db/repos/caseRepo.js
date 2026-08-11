'use strict';

async function findExistingPairs(conn, commandIds, voiceIds) {
  const commandPlaceholders = commandIds.map(() => '?').join(',');
  const voicePlaceholders = voiceIds.map(() => '?').join(',');
  const [rows] = await conn.query(
    `SELECT command_id, voice_id FROM test_case
     WHERE command_id IN (${commandPlaceholders}) AND voice_id IN (${voicePlaceholders})`,
    [...commandIds, ...voiceIds]
  );
  return rows;
}

async function insertCase(conn, row) {
  const [result] = await conn.query(
    'INSERT INTO test_case (command_id, voice_id, device_id, target_times) VALUES (?, ?, ?, ?)',
    [row.commandId, row.voiceId, row.deviceId || null, row.targetTimes]
  );
  return result.insertId;
}

/**
 * 并发安全领取：事务内 SELECT ... FOR UPDATE 锁定候选行后更新
 */
async function claimNext(db, deviceId) {
  const isPool = typeof db.getConnection === 'function';
  const conn = isPool ? await db.getConnection() : db;
  try {
    if (isPool) await conn.beginTransaction();
    const [rows] = await conn.query(
      `SELECT case_id, command_id, voice_id, device_id, target_times, done_times, status
       FROM test_case
       WHERE status IN ('PENDING', 'RUNNING')
         AND done_times < target_times
         AND (device_id IS NULL OR device_id = ?)
       ORDER BY case_id
       LIMIT 1 FOR UPDATE`,
      [deviceId]
    );
    if (!rows.length) {
      if (isPool) await conn.commit();
      return null;
    }
    const row = rows[0];
    await conn.query(
      "UPDATE test_case SET status = 'RUNNING', assignee_device = ?, updated_at = CURRENT_TIMESTAMP WHERE case_id = ?",
      [deviceId, row.case_id]
    );
    if (isPool) await conn.commit();
    return row;
  } catch (err) {
    if (isPool) await conn.rollback();
    throw err;
  } finally {
    if (isPool) conn.release();
  }
}

async function getRule(conn, caseId) {
  const [rows] = await conn.query(
    `SELECT pc.rule_json FROM test_case tc
     JOIN protocol_command pc ON tc.command_id = pc.command_id
     WHERE tc.case_id = ?`,
    [caseId]
  );
  return rows[0] ? rows[0].rule_json : null;
}
async function getCaseWithDetails(conn, caseId) {
  const [rows] = await conn.query(
    `SELECT tc.case_id, tc.command_id, tc.voice_id, tc.device_id, tc.target_times,
            tc.done_times, tc.status, tc.assignee_device, tc.created_at, tc.updated_at,
            pc.feature_name, pc.feature_id, pc.action_name, pc.cmd_code,
            p.protocol_id, p.name AS protocol_name, p.version AS protocol_version,
            v.voice_name
     FROM test_case tc
     JOIN protocol_command pc ON tc.command_id = pc.command_id
     JOIN protocol p ON pc.protocol_id = p.protocol_id
     JOIN voice v ON tc.voice_id = v.voice_id
     WHERE tc.case_id = ?`,
    [caseId]
  );
  return rows[0] || null;
}

async function listCases(conn, filters = {}) {
  const params = [];
  let where = 'WHERE 1=1';
  if (filters.status) {
    where += ' AND tc.status = ?';
    params.push(filters.status);
  }
  if (filters.protocolId) {
    where += ' AND p.protocol_id = ?';
    params.push(filters.protocolId);
  }
  if (filters.voiceId) {
    where += ' AND tc.voice_id = ?';
    params.push(filters.voiceId);
  }
  if (filters.deviceId) {
    where += ' AND (tc.device_id = ? OR tc.assignee_device = ?)';
    params.push(filters.deviceId, filters.deviceId);
  }
  const limit = Math.min(Math.max(filters.limit || 100, 1), 500);
  const offset = Math.max(filters.offset || 0, 0);
  params.push(limit, offset);
  const [rows] = await conn.query(
    `SELECT tc.case_id, tc.command_id, tc.voice_id, tc.device_id, tc.target_times,
            tc.done_times, tc.status, tc.assignee_device, tc.created_at, tc.updated_at,
            pc.feature_name, pc.cmd_code,
            p.protocol_id, p.name AS protocol_name, p.version AS protocol_version,
            v.voice_name
     FROM test_case tc
     JOIN protocol_command pc ON tc.command_id = pc.command_id
     JOIN protocol p ON pc.protocol_id = p.protocol_id
     JOIN voice v ON tc.voice_id = v.voice_id
     ${where}
     ORDER BY tc.case_id DESC
     LIMIT ? OFFSET ?`,
    params
  );
  return rows;
}

async function incrementProgress(conn, caseId) {
  await conn.query(
    'UPDATE test_case SET done_times = done_times + 1, updated_at = CURRENT_TIMESTAMP WHERE case_id = ?',
    [caseId]
  );
  const [rows] = await conn.query(
    'SELECT done_times, target_times FROM test_case WHERE case_id = ?',
    [caseId]
  );
  return rows[0]
    ? { done_times: rows[0].done_times, target_times: rows[0].target_times }
    : null;
}

async function markDone(conn, caseId) {
  await conn.query(
    "UPDATE test_case SET status = 'DONE', updated_at = CURRENT_TIMESTAMP WHERE case_id = ?",
    [caseId]
  );
}

async function recycleStale(conn, staleBefore) {
  const [result] = await conn.query(
    `UPDATE test_case SET status = 'PENDING', assignee_device = NULL, updated_at = CURRENT_TIMESTAMP
     WHERE status = 'RUNNING' AND updated_at < ?`,
    [staleBefore]
  );
  return { updated: result.affectedRows || 0 };
}

module.exports = {
  findExistingPairs,
  insertCase,
  claimNext,
  getCaseWithDetails,
  getRule,
  listCases,
  incrementProgress,
  markDone,
  recycleStale,
};
