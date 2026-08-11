'use strict';

/**
 * 协议规则导入（M2）
 * 输入：协议规则 JSON（{ protocol, commands: [] } 或纯数组）
 * 输出：Protocol / ProtocolCommand 入库行 + 校验错误清单
 */

const REQUIRED_COMMAND_FIELDS = ['cmdCode', 'cmdField', 'expectedFrame'];
const REQUIRED_FRAME_SPEC = ['checksum'];

function normalizeRule(raw, index) {
  const errors = [];
  const cmdCode = raw.cmdCode || raw.commandId; // 兼容两种字段名
  if (!cmdCode || typeof cmdCode !== 'string') {
    errors.push(`[${index}] 缺少字符串字段 cmdCode/commandId`);
  }
  for (const f of ['cmdField', 'expectedFrame']) {
    if (!raw[f] || typeof raw[f] !== 'string') errors.push(`[${index}] 缺少字符串字段 ${f}`);
  }
  if (!raw.frameSpec || typeof raw.frameSpec !== 'object') {
    errors.push(`[${index}] 缺少 frameSpec`);
  } else {
    for (const f of REQUIRED_FRAME_SPEC) {
      if (!raw.frameSpec[f]) errors.push(`[${index}] frameSpec 缺少 ${f}`);
    }
  }
  if (raw.dataLen !== undefined && !Number.isInteger(raw.dataLen)) {
    errors.push(`[${index}] dataLen 必须为整数`);
  }
  return { rule: { ...raw, cmdCode }, errors };
}

function importRules(payload) {
  const list = Array.isArray(payload) ? payload : (payload && payload.commands) || [];
  const protocol = payload && !Array.isArray(payload) ? payload.protocol : null;
  const results = { protocol: null, commands: [], errors: [] };

  if (protocol) {
    if (!protocol.version) {
      results.errors.push('protocol 缺少 version');
    } else {
      results.protocol = {
        name: protocol.name || 'Combo 通信协议',
        version: protocol.version,
        docSource: protocol.docSource || null,
        effectiveDate: protocol.effectiveDate || null,
      };
    }
  }

  list.forEach((raw, i) => {
    const { rule, errors } = normalizeRule(raw, i + 1);
    if (errors.length) {
      results.errors.push(...errors);
      return;
    }
    const dataLen =
      rule.dataLen != null
        ? rule.dataLen
        : rule.dataHex
          ? rule.dataHex.trim().split(/\s+/).length
          : null;
    results.commands.push({
      cmdCode: rule.cmdCode,
      featureName: rule.featureName || rule.feature || rule.cmdCode,
      featureId: rule.feature || null,
      actionName: rule.action || null,
      cmdField: rule.cmdField,
      propertyVal: rule.property || null,
      functionVal: rule.function || null,
      dataLen,
      expectedFrame: rule.expectedFrame,
      checksumType: rule.frameSpec.checksum,
      ruleJson: JSON.stringify(rule),
    });
  });

  return results;
}

function esc(s) {
  return String(s).replace(/'/g, "''");
}

/** 生成 MySQL 可直接执行的 INSERT 语句（不含事务，建议在事务中执行） */
function toInsertSql(result, protocolId = 1) {
  const lines = [];
  if (result.protocol) {
    lines.push('INSERT INTO protocol (name, version, effective_date, doc_source)');
    lines.push(
      `VALUES ('${esc(result.protocol.name)}', '${esc(result.protocol.version)}', ` +
        `${result.protocol.effectiveDate ? `'${esc(result.protocol.effectiveDate)}'` : 'NULL'}, ` +
        `${result.protocol.docSource ? `'${esc(result.protocol.docSource)}'` : 'NULL'});`,
    );
  }
  for (const c of result.commands) {
    lines.push(
      `INSERT INTO protocol_command (protocol_id, cmd_code, feature_name, feature_id, action_name, cmd_field, property_val, function_val, data_len, expected_frame, checksum_type, rule_json) ` +
        `VALUES (${protocolId}, '${esc(c.cmdCode)}', '${esc(c.featureName)}', ` +
        `${c.featureId ? `'${esc(c.featureId)}'` : 'NULL'}, ${c.actionName ? `'${esc(c.actionName)}'` : 'NULL'}, ` +
        `'${esc(c.cmdField)}', ${c.propertyVal ? `'${esc(c.propertyVal)}'` : 'NULL'}, ${c.functionVal ? `'${esc(c.functionVal)}'` : 'NULL'}, ` +
        `${c.dataLen}, '${esc(c.expectedFrame)}', '${esc(c.checksumType)}', '${esc(c.ruleJson)}');`,
    );
  }
  return lines.join('\n');
}

module.exports = { importRules, toInsertSql, normalizeRule };
