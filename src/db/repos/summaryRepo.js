'use strict';

async function refresh(conn, caseId) {
  await conn.query(
    `INSERT INTO test_case_summary
       (case_id, total, success_count, avg_wake_time_ms, compare_pass_count, completed_at)
     SELECT ?, COUNT(*), SUM(wake_result = 'SUCCESS'), CAST(AVG(wake_time_ms) AS DECIMAL(10,2)),
            SUM(compare_result = 'PASS'), CURRENT_TIMESTAMP
     FROM test_record WHERE case_id = ?
     ON DUPLICATE KEY UPDATE
       total = VALUES(total),
       success_count = VALUES(success_count),
       avg_wake_time_ms = VALUES(avg_wake_time_ms),
       compare_pass_count = VALUES(compare_pass_count),
       completed_at = CURRENT_TIMESTAMP`,
    [caseId, caseId]
  );
  return { caseId };
}

async function getSummary(conn, caseId) {
  const [rows] = await conn.query(
    `SELECT ts.case_id, ts.total, ts.success_count, ts.avg_wake_time_ms,
            ts.compare_pass_count, ts.completed_at
     FROM test_case_summary ts WHERE ts.case_id = ?`,
    [caseId]
  );
  return rows[0] || null;
}

module.exports = { refresh, getSummary };
