'use strict';

async function listProtocols(conn) {
  const [rows] = await conn.query(`
    SELECT p.protocol_id, p.name, p.version, p.effective_date, p.doc_source, p.created_at,
      (SELECT COUNT(*) FROM protocol_command pc WHERE pc.protocol_id = p.protocol_id) AS command_count
    FROM protocol p
    ORDER BY p.created_at DESC, p.protocol_id DESC`);
  return rows;
}

async function findProtocol(conn, name, version) {
  const [rows] = await conn.query(
    'SELECT protocol_id FROM protocol WHERE name = ? AND version = ?',
    [name, version]
  );
  return rows[0] || null;
}

async function insertProtocol(conn, protocol) {
  const [result] = await conn.query(
    'INSERT INTO protocol (name, version, effective_date, doc_source) VALUES (?, ?, ?, ?)',
    [
      protocol.name,
      protocol.version,
      protocol.effectiveDate || null,
      protocol.docSource || null,
    ]
  );
  return result.insertId;
}

async function insertCommand(conn, protocolId, command) {
  const [result] = await conn.query(
    `INSERT INTO protocol_command
      (protocol_id, cmd_code, feature_name, feature_id, action_name, cmd_field,
       property_val, function_val, data_len, expected_frame, checksum_type, rule_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      protocolId,
      command.cmdCode,
      command.featureName,
      command.featureId,
      command.actionName,
      command.cmdField,
      command.propertyVal,
      command.functionVal,
      command.dataLen,
      command.expectedFrame,
      command.checksumType,
      command.ruleJson,
    ]
  );
  return result.insertId;
}

async function listCommands(conn, filters = {}) {
  const params = [];
  let where = 'WHERE 1=1';
  if (filters.protocolId) {
    where += ' AND pc.protocol_id = ?';
    params.push(filters.protocolId);
  }
  if (filters.featureId) {
    where += ' AND pc.feature_id = ?';
    params.push(filters.featureId);
  }
  const [rows] = await conn.query(
    `SELECT pc.command_id, pc.protocol_id, p.name AS protocol_name, p.version AS protocol_version,
      pc.cmd_code, pc.feature_name, pc.feature_id, pc.action_name, pc.cmd_field,
      pc.property_val, pc.function_val, pc.data_len, pc.expected_frame, pc.checksum_type, pc.rule_json
    FROM protocol_command pc
    JOIN protocol p ON pc.protocol_id = p.protocol_id
    ${where}
    ORDER BY pc.command_id`,
    params
  );
  return rows;
}

module.exports = { listProtocols, findProtocol, insertProtocol, insertCommand, listCommands };
