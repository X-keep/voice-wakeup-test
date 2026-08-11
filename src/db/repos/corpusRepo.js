'use strict';

async function insertMany(conn, items) {
  if (!items.length) return 0;
  const placeholders = items.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
  const params = [];
  for (const it of items) {
    params.push(
      it.seqNo,
      it.intent,
      it.functionName,
      it.actionName,
      it.phrase,
      it.seatSupported,
      it.replySound,
      it.remark,
      it.sourceFile
    );
  }
  const [result] = await conn.query(
    `INSERT INTO corpus_entry
      (seq_no, intent, function_name, action_name, phrase, seat_supported, reply_sound, remark, source_file)
     VALUES ${placeholders}`,
    params
  );
  return result.affectedRows || 0;
}

function buildWhere(filters) {
  const params = [];
  let where = 'WHERE 1=1';
  if (filters.intent) {
    where += ' AND intent = ?';
    params.push(filters.intent);
  }
  if (filters.functionName) {
    where += ' AND function_name = ?';
    params.push(filters.functionName);
  }
  if (filters.q) {
    where += ' AND phrase LIKE ?';
    params.push(`%${filters.q}%`);
  }
  return { where, params };
}

async function list(conn, filters = {}) {
  const { where, params } = buildWhere(filters);
  const limit = Math.min(Math.max(filters.limit || 200, 1), 1000);
  const offset = Math.max(filters.offset || 0, 0);
  params.push(limit, offset);
  const [rows] = await conn.query(
    `SELECT corpus_id, seq_no, intent, function_name, action_name, phrase,
            seat_supported, reply_sound, remark, source_file, created_at
     FROM corpus_entry ${where}
     ORDER BY corpus_id
     LIMIT ? OFFSET ?`,
    params
  );
  return rows;
}

async function stats(conn) {
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS total,
            COUNT(DISTINCT intent) AS intent_count,
            COUNT(DISTINCT function_name) AS function_count
     FROM corpus_entry`
  );
  return rows[0] || { total: 0, intent_count: 0, function_count: 0 };
}

async function listIntents(conn) {
  const [rows] = await conn.query(
    `SELECT DISTINCT intent FROM corpus_entry
     WHERE intent IS NOT NULL AND intent <> ''
     ORDER BY intent`
  );
  return rows.map((r) => r.intent);
}

async function listFunctions(conn) {
  const [rows] = await conn.query(
    `SELECT DISTINCT function_name FROM corpus_entry
     WHERE function_name IS NOT NULL AND function_name <> ''
     ORDER BY function_name`
  );
  return rows.map((r) => r.function_name);
}

module.exports = { insertMany, list, stats, listIntents, listFunctions };