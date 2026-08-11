'use strict';

/**
 * 协议比对引擎（M2）
 * 帧格式：以 combo（D1 D1/D0 D0）帧为准（Q-01 已确认），LRC 校验；
 * 兼容保留 5A/A5 + CRC16 帧（rule.frameSpec.format = '5A-A5' 时启用）。
 * 纯函数实现，规则来自 ProtocolCommand.rule_json（配置化，FR-05-03）。
 *
 * 比对层级：
 *  - L1 业务字段：字段名/类型/必填/枚举
 *  - L2 指令映射：功能标识/动作 → 命令字段/属性/功能
 *  - L3 帧格式：帧头/LEN/CMD/消息体/LRC + 期望帧比对
 */

// ---------- 基础工具 ----------

/** 将 "D1 D1 07" 形式的十六进制串解析为字节数组；通配符仅允许出现在期望帧中 */
function parseHex(hexStr) {
  if (typeof hexStr !== 'string') throw new TypeError('hexStr 必须为字符串');
  const tokens = hexStr.trim().split(/\s+/).filter(Boolean);
  const bytes = tokens.map((tok) => {
    if (!/^[0-9a-fA-F]{2}$/.test(tok)) throw new Error(`非法字节: ${tok}`);
    return parseInt(tok, 16);
  });
  if (bytes.length === 0) throw new Error('空帧');
  return bytes;
}

function toHex(bytes) {
  return bytes.map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');
}

/**
 * combo 帧 LRC：0x100 - (sum & 0xFF)
 * 覆盖 CMD..MESSAGE（不含帧头、LEN、LRC 本身）。
 * 例：D1 D1 03 01 01 FE → lrc([0x01, 0x01]) = 0xFE
 */
function lrc(bytes) {
  const sum = bytes.reduce((acc, b) => acc + b, 0) & 0xff;
  return (0x100 - sum) & 0xff;
}

/**
 * 5A/A5 帧 CRC16：x16 + x12 + x5 + 1, init 0xFFFF
 * 按协议文档 C 代码复刻（uint16_t 语义），兼容旧帧使用。
 */
function crc16(bytes) {
  let sum = 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    sum = (((sum >> 8) | (sum << 8)) & 0xffff) ^ bytes[i];
    sum ^= (sum & 0xff) >> 4;
    sum ^= (sum << 12) & 0xffff;
    sum ^= ((sum & 0xff) << 5) & 0xffff;
    sum &= 0xffff;
  }
  return sum;
}

/** CRC 结果 → 帧内 2 字节（大端） */
function checksumToBytes(sum) {
  return [(sum >> 8) & 0xff, sum & 0xff];
}

// ---------- L1 业务字段 ----------

function checkL1(payload, rule) {
  const details = [];
  const fields = rule.fields || [];
  const root =
    payload && typeof payload === 'object' && 'payload' in payload
      ? payload.payload
      : payload;
  for (const f of fields) {
    const val = root ? root[f.name] : undefined;
    if (f.required && (val === undefined || val === null || val === '')) {
      details.push({
        fieldPath: f.name,
        layer: 'L1',
        expected: '必填',
        actual: String(val),
        status: 'MISSING',
        message: `缺少必填字段 ${f.name}`,
      });
      continue;
    }
    if (val === undefined) continue;
    if (f.type === 'string' && typeof val !== 'string') {
      details.push({
        fieldPath: f.name,
        layer: 'L1',
        expected: `string`,
        actual: typeof val,
        status: 'MISMATCH',
        message: `${f.name} 类型错误，期望 string`,
      });
      continue;
    }
    if (f.type === 'integer' && !Number.isInteger(val)) {
      details.push({
        fieldPath: f.name,
        layer: 'L1',
        expected: `integer`,
        actual: typeof val,
        status: 'MISMATCH',
        message: `${f.name} 类型错误，期望 integer`,
      });
      continue;
    }
    if (Array.isArray(f.enum) && !f.enum.includes(val)) {
      details.push({
        fieldPath: f.name,
        layer: 'L1',
        expected: f.enum.join('|'),
        actual: String(val),
        status: 'MISMATCH',
        message: `${f.name} 不在允许枚举 [${f.enum.join(', ')}] 内`,
      });
    }
  }
  return details;
}

// ---------- L2 指令映射 ----------

function checkL2(payload, rule) {
  const details = [];
  const p =
    payload && typeof payload === 'object' && 'payload' in payload
      ? payload.payload
      : payload;
  if (!p || typeof p !== 'object') return details;
  if (rule.feature != null && p.feature !== undefined && p.feature !== rule.feature) {
    details.push({
      fieldPath: 'payload.feature',
      layer: 'L2',
      expected: rule.feature,
      actual: String(p.feature),
      status: 'MISMATCH',
      message: `功能标识不匹配：期望 ${rule.feature}，实际 ${p.feature}`,
    });
  }
  if (rule.action != null && p.action !== undefined && p.action !== rule.action) {
    details.push({
      fieldPath: 'payload.action',
      layer: 'L2',
      expected: rule.action,
      actual: String(p.action),
      status: 'MISMATCH',
      message: `动作不匹配：期望 ${rule.action}，实际 ${p.action}`,
    });
  }
  return details;
}

// ---------- L3 帧格式 ----------

/** 期望帧通配比对：xx/nn 为通配符 */
function matchExpectedFrame(bytes, rule) {
  const details = [];
  if (!rule.expectedFrame) return details;
  const expTokens = rule.expectedFrame.trim().split(/\s+/);
  if (expTokens.length !== bytes.length) {
    details.push({
      fieldPath: 'frame',
      layer: 'L3',
      expected: `${expTokens.length} 字节`,
      actual: `${bytes.length} 字节`,
      status: 'MISMATCH',
      message: '与期望完整帧长度不一致',
    });
    return details;
  }
  expTokens.forEach((tok, idx) => {
    const t = tok.toLowerCase();
    if (t === 'xx' || t === 'nn') return;
    const exp = parseInt(tok, 16);
    if (!Number.isNaN(exp) && bytes[idx] !== exp) {
      details.push({
        fieldPath: `frame[${idx}]`,
        layer: 'L3',
        expected: tok.toUpperCase(),
        actual: toHex([bytes[idx]]),
        status: 'MISMATCH',
        message: `第 ${idx + 1} 字节与期望帧不一致`,
      });
    }
  });
  return details;
}

/**
 * combo 帧（Q-01 确认，默认格式）：
 *   HEAD 2B（D1 D1 下行/MCU→模组，D0 D0 上行/模组→MCU）
 *   + LEN 1B（CMD + MESSAGE + LRC 的字节数）
 *   + CMD 1B + MESSAGE nB + LRC 1B
 */
function splitComboFrame(bytes) {
  if (bytes.length < 4) return { error: `帧长不足：实际 ${bytes.length} 字节` };
  const len = bytes[2];
  const expectedTotal = 3 + len;
  if (bytes.length !== expectedTotal) {
    return { error: `帧长不符：期望 ${expectedTotal}（LEN=${len}），实际 ${bytes.length}` };
  }
  return {
    head: bytes.slice(0, 2),
    len,
    cmd: bytes[3],
    message: bytes.slice(4, 3 + len - 1),
    lrc: bytes[2 + len],
  };
}

function checkL3Combo(frameHex, rule) {
  let bytes;
  try {
    bytes = parseHex(frameHex);
  } catch (e) {
    return [
      {
        fieldPath: 'frame',
        layer: 'L3',
        expected: '合法十六进制帧',
        actual: String(frameHex),
        status: 'PARSE_ERROR',
        message: e.message,
      },
    ];
  }

  const frame = splitComboFrame(bytes);
  if (frame.error) {
    return [
      {
        fieldPath: 'frame',
        layer: 'L3',
        expected: 'combo 帧结构',
        actual: toHex(bytes),
        status: 'MISMATCH',
        message: frame.error,
      },
    ];
  }

  const details = [];
  const expectedHead =
    rule.frameSpec && rule.frameSpec.head ? rule.frameSpec.head : 'D1 D1';
  const headBytes = parseHex(expectedHead);
  if (toHex(frame.head) !== toHex(headBytes)) {
    details.push({
      fieldPath: 'frame.head',
      layer: 'L3',
      expected: expectedHead,
      actual: toHex(frame.head),
      status: 'MISMATCH',
      message: '帧头不匹配（D1 D1 为下行/MCU→模组，D0 D0 为上行/模组→MCU）',
    });
  }

  if (rule.cmdField) {
    const cmdBytes = parseHex(rule.cmdField);
    if (cmdBytes.length === 1 && frame.cmd !== cmdBytes[0]) {
      details.push({
        fieldPath: 'frame.cmd',
        layer: 'L3',
        expected: rule.cmdField,
        actual: toHex([frame.cmd]),
        status: 'MISMATCH',
        message: 'CMD 命令字段不匹配',
      });
    }
  }

  const expectedLrc = lrc([frame.cmd, ...frame.message]);
  if (frame.lrc !== expectedLrc) {
    details.push({
      fieldPath: 'frame.lrc',
      layer: 'L3',
      expected: toHex([expectedLrc]),
      actual: toHex([frame.lrc]),
      status: 'CHECKSUM',
      message: 'LRC 校验不通过',
    });
  }

  details.push(...matchExpectedFrame(bytes, rule));
  return details;
}

/** 5A/A5 帧：5A + 版本 + 序号 + 类型 + 控制位 + 保留 + 长度 + 数据 + CRC16 + A5（兼容保留） */
function splitFrame(bytes) {
  if (bytes.length < 11) return { error: `帧长不足：实际 ${bytes.length} 字节` };
  const dataLen = (bytes[7] << 8) | bytes[8];
  const expectedTotal = 12 + dataLen;
  if (bytes.length !== expectedTotal) {
    return { error: `帧长不符：期望 ${expectedTotal}，实际 ${bytes.length}` };
  }
  return {
    start: bytes[0],
    version: bytes[1],
    seq: bytes[2],
    packetType: bytes[3],
    control: bytes[4],
    reserved: [bytes[5], bytes[6]],
    dataLen,
    data: bytes.slice(9, 9 + dataLen),
    crc: (bytes[9 + dataLen] << 8) | bytes[10 + dataLen],
    end: bytes[11 + dataLen],
  };
}

function checkL3A5(frameHex, rule) {
  let bytes;
  try {
    bytes = parseHex(frameHex);
  } catch (e) {
    return [
      {
        fieldPath: 'frame',
        layer: 'L3',
        expected: '合法十六进制帧',
        actual: String(frameHex),
        status: 'PARSE_ERROR',
        message: e.message,
      },
    ];
  }

  const frame = splitFrame(bytes);
  if (frame.error) {
    return [
      {
        fieldPath: 'frame',
        layer: 'L3',
        expected: '帧结构',
        actual: toHex(bytes),
        status: 'MISMATCH',
        message: frame.error,
      },
    ];
  }

  const details = [];
  const checks = [
    { name: '起始位', pass: frame.start === 0x5a, expected: '5A', actual: toHex([frame.start]) },
    { name: '协议版本', pass: frame.version === 0x02, expected: '02', actual: toHex([frame.version]) },
    { name: '包类型', pass: frame.packetType === 0x02 || frame.packetType === 0x03, expected: '02/03', actual: toHex([frame.packetType]) },
    { name: '控制位', pass: frame.control === 0xc0, expected: 'C0', actual: toHex([frame.control]) },
    { name: '保留位', pass: frame.reserved[0] === 0 && frame.reserved[1] === 0, expected: '00 00', actual: toHex(frame.reserved) },
    { name: '结束位', pass: frame.end === 0xa5, expected: 'A5', actual: toHex([frame.end]) },
  ];
  for (const c of checks) {
    if (!c.pass) {
      details.push({
        fieldPath: `frame.${c.name}`,
        layer: 'L3',
        expected: c.expected,
        actual: c.actual,
        status: 'MISMATCH',
        message: `${c.name} 不匹配`,
      });
    }
  }

  const crcExpected = crc16(bytes.slice(1, 9 + frame.dataLen));
  if (frame.crc !== crcExpected) {
    details.push({
      fieldPath: 'frame.crc',
      layer: 'L3',
      expected: toHex(checksumToBytes(crcExpected)),
      actual: toHex(checksumToBytes(frame.crc)),
      status: 'CHECKSUM',
      message: 'CRC16 校验不通过',
    });
  }

  if (rule.cmdField) {
    const cmdBytes = parseHex(rule.cmdField);
    const actualCmd = frame.data.slice(0, cmdBytes.length);
    if (toHex(actualCmd) !== toHex(cmdBytes)) {
      details.push({
        fieldPath: `frame.data[0..${cmdBytes.length - 1}]`,
        layer: 'L3',
        expected: rule.cmdField,
        actual: toHex(actualCmd),
        status: 'MISMATCH',
        message: '命令字段不匹配',
      });
    }
  }

  details.push(...matchExpectedFrame(bytes, rule));
  return details;
}

/** L3 入口：按 rule.frameSpec.format 选择帧格式，默认 combo（Q-01 已确认） */
function checkL3(frameHex, rule) {
  const format = rule.frameSpec && rule.frameSpec.format;
  return format === '5A-A5' ? checkL3A5(frameHex, rule) : checkL3Combo(frameHex, rule);
}

// ---------- 比对入口 ----------

/**
 * @param {{ dispatchJson?: object, deviceFrame?: string, rule: object }} input
 * @returns {{ result: 'PASS'|'FAIL', details: object[] }}
 */
function compare({ dispatchJson, deviceFrame, rule }) {
  const details = [
    ...(dispatchJson ? checkL1(dispatchJson, rule) : []),
    ...(dispatchJson ? checkL2(dispatchJson, rule) : []),
    ...(deviceFrame ? checkL3(deviceFrame, rule) : []),
  ];
  return { result: details.length === 0 ? 'PASS' : 'FAIL', details };
}

// ---------- 期望帧生成（测试与校验用） ----------

/**
 * 按规则生成一帧完整 combo 指令（默认，D1 D1/D0 D0 + LRC）。
 * 数据位优先使用 rule.dataHex（CMD + MESSAGE，不含 LRC）；
 * 否则按 cmdField + property + function 拼接。
 */
function buildFrameCombo(rule) {
  const head =
    rule.frameSpec && rule.frameSpec.head
      ? parseHex(rule.frameSpec.head)
      : [0xd1, 0xd1];
  const data = rule.dataHex
    ? parseHex(rule.dataHex)
    : [
        ...parseHex(rule.cmdField),
        ...(rule.property != null ? [parseInt(rule.property, 16)] : []),
        ...(rule.function != null ? [parseInt(rule.function, 16)] : []),
      ];
  const len = data.length + 1; // CMD + MESSAGE + LRC
  return toHex([...head, len, ...data, lrc(data)]);
}

/** 5A/A5 帧生成（兼容保留），用于单测与期望帧比对。 */
function buildFrame5A5({ rule, seq = 0, packetType = 0x02 }) {
  const data = rule.dataHex
    ? parseHex(rule.dataHex)
    : [
        ...parseHex(rule.cmdField),
        ...(rule.property != null ? [parseInt(rule.property, 16)] : []),
        ...(rule.function != null ? [parseInt(rule.function, 16)] : []),
      ];
  const len = data.length;
  const prefix = [0x5a, 0x02, seq & 0xff, packetType, 0xc0, 0x00, 0x00, (len >> 8) & 0xff, len & 0xff];
  const body = [...prefix, ...data];
  const crc = crc16(body.slice(1));
  return toHex([...body, ...checksumToBytes(crc), 0xa5]);
}

function buildFrame(opts) {
  const { rule } = opts;
  const format = rule.frameSpec && rule.frameSpec.format;
  if (format === '5A-A5') return buildFrame5A5(opts);
  return buildFrameCombo(rule);
}

module.exports = {
  parseHex,
  toHex,
  crc16,
  lrc,
  checksumToBytes,
  splitFrame,
  splitComboFrame,
  checkL1,
  checkL2,
  checkL3,
  checkL3Combo,
  checkL3A5,
  compare,
  buildFrame,
};
