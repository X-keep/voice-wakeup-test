'use strict';

async function findByApiKeyHash(conn, hash) {
  const [rows] = await conn.query(
    'SELECT device_id, device_name, active FROM device WHERE api_key_hash = ? AND active = 1',
    [hash]
  );
  return rows[0] || null;
}

async function getDevice(conn, deviceId) {
  const [rows] = await conn.query(
    'SELECT device_id, device_name, active FROM device WHERE device_id = ?',
    [deviceId]
  );
  return rows[0] || null;
}

module.exports = { findByApiKeyHash, getDevice };
