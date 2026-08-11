'use strict';

function buildRange(range) {
  const params = [];
  let where = '1=1';
  if (range.start) {
    where += ' AND r.created_at >= ?';
    params.push(range.start);
  }
  if (range.end) {
    where += ' AND r.created_at < ?';
    params.push(range.end);
  }
  return { where, params };
}

async function groupByProtocol(conn, range = {}) {
  const { where, params } = buildRange(range);
  const [rows] = await conn.query(
    `SELECT p.protocol_id, p.name AS protocol_name, p.version AS protocol_version,
      COUNT(r.record_id) AS test_count,
      SUM(CASE WHEN r.wake_result = 'SUCCESS' THEN 1 ELSE 0 END) AS success_count,
      CAST(AVG(r.wake_time_ms) AS DECIMAL(10,2)) AS avg_wake_time_ms,
      SUM(CASE WHEN r.compare_result = 'PASS' THEN 1 ELSE 0 END) AS compare_pass_count
    FROM test_record r
    JOIN test_case tc ON r.case_id = tc.case_id
    JOIN protocol_command pc ON tc.command_id = pc.command_id
    JOIN protocol p ON pc.protocol_id = p.protocol_id
    WHERE ${where}
    GROUP BY p.protocol_id, p.name, p.version
    ORDER BY p.protocol_id`,
    params
  );
  return rows;
}

async function groupByVoice(conn, range = {}) {
  const { where, params } = buildRange(range);
  const [rows] = await conn.query(
    `SELECT v.voice_id, v.voice_name,
      COUNT(r.record_id) AS test_count,
      SUM(CASE WHEN r.wake_result = 'SUCCESS' THEN 1 ELSE 0 END) AS success_count,
      CAST(AVG(r.wake_time_ms) AS DECIMAL(10,2)) AS avg_wake_time_ms,
      SUM(CASE WHEN r.compare_result = 'PASS' THEN 1 ELSE 0 END) AS compare_pass_count
    FROM test_record r
    JOIN test_case tc ON r.case_id = tc.case_id
    JOIN voice v ON tc.voice_id = v.voice_id
    WHERE ${where}
    GROUP BY v.voice_id, v.voice_name
    ORDER BY v.voice_id`,
    params
  );
  return rows;
}

module.exports = { groupByProtocol, groupByVoice };
