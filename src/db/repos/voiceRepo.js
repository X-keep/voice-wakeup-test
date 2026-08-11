'use strict';

async function listVoices(conn, opts = {}) {
  const where = opts.activeOnly ? 'WHERE active = 1' : '';
  const [rows] = await conn.query(
    `SELECT voice_id, voice_name, engine, params_json, active, created_at
     FROM voice ${where}
     ORDER BY voice_id`
  );
  return rows;
}

async function insertVoice(conn, voice) {
  const [result] = await conn.query(
    'INSERT INTO voice (voice_name, engine, params_json, active) VALUES (?, ?, ?, ?)',
    [voice.voiceName, voice.engine || 'LOCAL_TTS', voice.paramsJson || null, voice.active ? 1 : 0]
  );
  return result.insertId;
}

async function getVoice(conn, voiceId) {
  const [rows] = await conn.query(
    `SELECT voice_id, voice_name, engine, params_json, active, created_at
     FROM voice WHERE voice_id = ?`,
    [voiceId]
  );
  return rows[0] || null;
}

async function updateActive(conn, voiceId, active) {
  const [result] = await conn.query(
    'UPDATE voice SET active = ? WHERE voice_id = ?',
    [active ? 1 : 0, voiceId]
  );
  return result.affectedRows > 0;
}

module.exports = { listVoices, insertVoice, getVoice, updateActive };
