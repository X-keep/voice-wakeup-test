'use strict';

/** 入队：同一 record+target 已存在 PENDING/FAILED（且仍有重试机会）时不再重复 */
async function enqueue(conn, recordId, targetName, maxRetries) {
  const [result] = await conn.query(
    `INSERT INTO upload_record (record_id, target, status)
     SELECT ?, ?, 'PENDING' FROM DUAL
     WHERE NOT EXISTS (
       SELECT 1 FROM upload_record u
       WHERE u.record_id = ? AND u.target = ?
         AND u.status IN ('PENDING', 'FAILED')
         AND u.retry_count < ?
     )`,
    [recordId, targetName, recordId, targetName, maxRetries]
  );
  return result.affectedRows > 0 ? result.insertId : null;
}

async function listRetryable(conn, opts = {}) {
  const statuses = Array.isArray(opts.statuses) ? opts.statuses : ['PENDING', 'FAILED'];
  const placeholders = statuses.map(() => '?').join(',');
  const [rows] = await conn.query(
    `SELECT upload_id, record_id, target, retry_count
     FROM upload_record
     WHERE status IN (${placeholders})
       AND retry_count < ?
       AND (next_retry_at IS NULL OR next_retry_at <= ?)
     ORDER BY upload_id
     LIMIT ?`,
    [...statuses, opts.maxRetries, opts.now || new Date(), opts.limit || 100]
  );
  return rows;
}

async function getUpload(conn, uploadId) {
  const [rows] = await conn.query(
    `SELECT u.upload_id, u.record_id, u.target, u.status, u.response, u.retry_count,
            u.next_retry_at, u.uploaded_at, u.created_at,
            r.request_id, r.case_id, r.attempt_no, r.wake_result, r.wake_time_ms,
            r.compare_result, r.dispatch_json, r.device_frame, r.tester,
            r.created_at AS record_created_at,
            p.name AS protocol_name, p.version AS protocol_version,
            pc.feature_name, v.voice_name, d.device_name,
            t.url AS target_url, t.auth_config_encrypted, t.field_mapping,
            t.enabled AS target_enabled,
            (SELECT GROUP_CONCAT(CONCAT(cd.field_path, ':', IFNULL(cd.expected, ''), ' ≠ ', IFNULL(cd.actual, '')) SEPARATOR '; ')
             FROM compare_detail cd WHERE cd.record_id = r.record_id) AS diff_summary
     FROM upload_record u
     JOIN test_record r ON u.record_id = r.record_id
     JOIN test_case tc ON r.case_id = tc.case_id
     JOIN protocol_command pc ON tc.command_id = pc.command_id
     JOIN protocol p ON pc.protocol_id = p.protocol_id
     JOIN voice v ON tc.voice_id = v.voice_id
     JOIN device d ON r.device_id = d.device_id
     JOIN upload_target t ON u.target = t.name
     WHERE u.upload_id = ?`,
    [uploadId]
  );
  return rows[0] || null;
}

async function updateState(conn, uploadId, patch) {
  await conn.query(
    `UPDATE upload_record
     SET status = ?, response = ?, retry_count = ?, next_retry_at = ?, uploaded_at = ?
     WHERE upload_id = ?`,
    [
      patch.status,
      patch.response || null,
      patch.retryCount,
      patch.nextRetryAt || null,
      patch.uploadedAt || null,
      uploadId,
    ]
  );
}

async function resetForRetry(conn, uploadId) {
  await conn.query(
    `UPDATE upload_record SET status = 'PENDING', retry_count = 0, next_retry_at = NULL
     WHERE upload_id = ?`,
    [uploadId]
  );
}

async function findLatestForRecord(conn, recordId, targetName) {
  const params = [recordId];
  let where = 'WHERE record_id = ?';
  if (targetName) {
    where += ' AND target = ?';
    params.push(targetName);
  }
  const [rows] = await conn.query(
    `SELECT upload_id FROM upload_record ${where} ORDER BY upload_id DESC LIMIT 1`,
    params
  );
  return rows[0] || null;
}

async function forceRetry(conn, recordId, targetName, maxRetries) {
  const latest = await findLatestForRecord(conn, recordId, targetName);
  if (latest) {
    await resetForRetry(conn, latest.upload_id);
    return latest.upload_id;
  }
  return enqueue(conn, recordId, targetName, maxRetries);
}

async function listUploads(conn, filters = {}) {
  const params = [];
  let where = 'WHERE 1=1';
  if (filters.status) {
    where += ' AND u.status = ?';
    params.push(filters.status);
  }
  if (filters.recordId) {
    where += ' AND u.record_id = ?';
    params.push(filters.recordId);
  }
  const limit = Math.min(Math.max(filters.limit || 100, 1), 500);
  const offset = Math.max(filters.offset || 0, 0);
  params.push(limit, offset);
  const [rows] = await conn.query(
    `SELECT u.upload_id, u.record_id, u.target, u.status, u.retry_count,
            u.next_retry_at, u.uploaded_at, u.created_at,
            r.case_id, r.attempt_no, r.wake_result, r.compare_result, r.tester,
            d.device_name
     FROM upload_record u
     JOIN test_record r ON u.record_id = r.record_id
     JOIN device d ON r.device_id = d.device_id
     ${where}
     ORDER BY u.upload_id DESC
     LIMIT ? OFFSET ?`,
    params
  );
  return rows;
}

module.exports = {
  enqueue,
  listRetryable,
  getUpload,
  updateState,
  resetForRetry,
  findLatestForRecord,
  forceRetry,
  listUploads,
};
