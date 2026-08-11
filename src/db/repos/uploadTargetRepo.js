'use strict';

async function listTargets(conn) {
  const [rows] = await conn.query(
    `SELECT target_id, name, url, field_mapping, enabled, created_at
     FROM upload_target ORDER BY target_id`
  );
  return rows;
}

async function getTarget(conn, targetId) {
  const [rows] = await conn.query(
    `SELECT target_id, name, url, auth_config_encrypted, field_mapping, enabled
     FROM upload_target WHERE target_id = ?`,
    [targetId]
  );
  return rows[0] || null;
}

async function insertTarget(conn, target) {
  const [result] = await conn.query(
    `INSERT INTO upload_target (name, url, auth_config_encrypted, field_mapping, enabled)
     VALUES (?, ?, ?, ?, ?)`,
    [target.name, target.url, target.authEncrypted || null, target.fieldMapping || null, target.enabled ? 1 : 0]
  );
  return result.insertId;
}

async function updateTarget(conn, targetId, patch) {
  await conn.query(
    `UPDATE upload_target
     SET name = ?, url = ?, auth_config_encrypted = ?, field_mapping = ?, enabled = ?
     WHERE target_id = ?`,
    [
      patch.name,
      patch.url,
      patch.authEncrypted || null,
      patch.fieldMapping || null,
      patch.enabled ? 1 : 0,
      targetId,
    ]
  );
}

module.exports = { listTargets, getTarget, insertTarget, updateTarget };
