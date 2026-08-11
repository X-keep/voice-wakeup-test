'use strict';

const DIFF_SUMMARY = `
  (SELECT GROUP_CONCAT(CONCAT(cd.field_path, ':', IFNULL(cd.expected, ''), ' ≠ ', IFNULL(cd.actual, '')) SEPARATOR '; ')
   FROM compare_detail cd WHERE cd.record_id = r.record_id) AS diff_summary`;

const RECORD_COLUMNS = `
  r.record_id, r.attempt_no, r.wake_result, r.wake_time_ms, r.compare_result,
  r.dispatch_json, r.device_frame, r.raw_log, r.tester, r.created_at,
  p.name AS protocol_name, p.version AS protocol_version,
  pc.feature_name, pc.feature_id, pc.action_name, pc.cmd_code,
  v.voice_id, v.voice_name, d.device_id, d.device_name,
  ${DIFF_SUMMARY}`;

const RECORD_FROM = `
  FROM test_record r
  JOIN test_case tc ON r.case_id = tc.case_id
  JOIN protocol_command pc ON tc.command_id = pc.command_id
  JOIN protocol p ON pc.protocol_id = p.protocol_id
  JOIN voice v ON tc.voice_id = v.voice_id
  JOIN device d ON r.device_id = d.device_id`;

function buildRecordWhere(filters) {
  const params = [];
  let where = 'WHERE 1=1';
  if (filters.caseId) {
    where += ' AND r.case_id = ?';
    params.push(filters.caseId);
  }
  if (filters.protocolId) {
    where += ' AND p.protocol_id = ?';
    params.push(filters.protocolId);
  }
  if (filters.voiceId) {
    where += ' AND v.voice_id = ?';
    params.push(filters.voiceId);
  }
  if (filters.deviceId) {
    where += ' AND r.device_id = ?';
    params.push(filters.deviceId);
  }
  if (filters.tester) {
    where += ' AND r.tester LIKE ?';
    params.push(`%${filters.tester}%`);
  }
  if (filters.wakeResult) {
    where += ' AND r.wake_result = ?';
    params.push(filters.wakeResult);
  }
  if (filters.compareResult) {
    where += ' AND r.compare_result = ?';
    params.push(filters.compareResult);
  }
  if (filters.start) {
    where += ' AND r.created_at >= ?';
    params.push(filters.start);
  }
  if (filters.end) {
    where += ' AND r.created_at < ?';
    params.push(filters.end);
  }
  return { where, params };
}

async function findByRequestId(conn, requestId) {
  const [rows] = await conn.query(
    `SELECT r.record_id, r.request_id, r.case_id, r.attempt_no, r.device_id, r.tester,
            r.wake_result, r.wake_time_ms, r.compare_result, r.created_at
     FROM test_record r WHERE r.request_id = ?`,
    [requestId]
  );
  return rows[0] || null;
}

async function getCaseForReport(conn, caseId) {
  const [rows] = await conn.query(
    `SELECT tc.case_id, tc.target_times, tc.done_times, tc.status, tc.command_id, tc.voice_id,
            pc.rule_json
     FROM test_case tc
     JOIN protocol_command pc ON tc.command_id = pc.command_id
     WHERE tc.case_id = ?`,
    [caseId]
  );
  return rows[0] || null;
}

async function insertRecord(conn, fields) {
  const [result] = await conn.query(
    `INSERT INTO test_record
      (request_id, case_id, attempt_no, device_id, tester, wake_result, wake_time_ms,
       dispatch_json, device_frame, compare_result, raw_log)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      fields.requestId,
      fields.caseId,
      fields.attemptNo,
      fields.deviceId,
      fields.tester,
      fields.wakeResult,
      fields.wakeTimeMs,
      fields.dispatchJson,
      fields.deviceFrame,
      fields.compareResult,
      fields.rawLog,
    ]
  );
  return result.insertId;
}

async function insertCompareDetails(conn, recordId, details) {
  for (const d of details) {
    await conn.query(
      `INSERT INTO compare_detail (record_id, field_path, expected, actual, status, message)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        recordId,
        d.fieldPath || d.field_path || '',
        d.expected != null ? String(d.expected) : null,
        d.actual != null ? String(d.actual) : null,
        d.status,
        d.message || null,
      ]
    );
  }
}

async function listRecords(conn, filters = {}) {
  const { where, params } = buildRecordWhere(filters);
  const limit = Math.min(Math.max(filters.limit || 100, 1), 500);
  const offset = Math.max(filters.offset || 0, 0);
  params.push(limit, offset);
  const [rows] = await conn.query(
    `SELECT ${RECORD_COLUMNS} ${RECORD_FROM} ${where}
     ORDER BY r.record_id DESC
     LIMIT ? OFFSET ?`,
    params
  );
  return rows;
}

/** 升序分页（游标），供 CSV 流式导出 */
async function fetchRecordsPage(conn, filters, lastId, limit) {
  const { where, params } = buildRecordWhere(filters);
  params.push(lastId, limit);
  const [rows] = await conn.query(
    `SELECT ${RECORD_COLUMNS} ${RECORD_FROM} ${where}
       AND r.record_id > ?
     ORDER BY r.record_id ASC
     LIMIT ?`,
    params
  );
  return rows;
}

async function getRecord(conn, recordId) {
  const [rows] = await conn.query(
    `SELECT ${RECORD_COLUMNS} ${RECORD_FROM} WHERE r.record_id = ?`,
    [recordId]
  );
  return rows[0] || null;
}

async function getCompareDetails(conn, recordId) {
  const [rows] = await conn.query(
    `SELECT detail_id, field_path, expected, actual, status, message
     FROM compare_detail WHERE record_id = ? ORDER BY detail_id`,
    [recordId]
  );
  return rows;
}

/**
 * 数据保留清理（NFR-07 / Q-08：默认 30 天）。
 * 删除 created_at 早于 cutoff 的测试记录及其比对明细、H5 上传记录。
 */
async function deleteBefore(conn, cutoff) {
  const [details] = await conn.query(
    `DELETE cd FROM compare_detail cd
     JOIN test_record r ON cd.record_id = r.record_id
     WHERE r.created_at < ?`,
    [cutoff]
  );
  const [uploads] = await conn.query(
    `DELETE ur FROM upload_record ur
     JOIN test_record r ON ur.record_id = r.record_id
     WHERE r.created_at < ?`,
    [cutoff]
  );
  const [records] = await conn.query(
    'DELETE FROM test_record WHERE created_at < ?',
    [cutoff]
  );
  return {
    deletedRecords: records.affectedRows || 0,
    deletedDetails: details.affectedRows || 0,
    deletedUploads: uploads.affectedRows || 0,
  };
}

/** 用例进度 +1，返回最新进度（与 caseRepo 保持一致） */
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

module.exports = {
  findByRequestId,
  getCaseForReport,
  insertRecord,
  insertCompareDetails,
  listRecords,
  fetchRecordsPage,
  getRecord,
  getCompareDetails,
  buildRecordWhere,
  incrementProgress,
  markDone,
  deleteBefore,
};
