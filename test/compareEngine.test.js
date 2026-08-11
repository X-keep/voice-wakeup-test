'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const {
  compare,
  crc16,
  lrc,
  buildFrame,
  parseHex,
  toHex,
} = require('../src/services/compareEngine');
const { importRules, toInsertSql } = require('../src/services/protocolImporter');

const sample = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'scripts', 'sample-rules.json'), 'utf8'),
);
const byId = Object.fromEntries(sample.commands.map((c) => [c.cmdCode, c]));

test('lrc 计算符合 combo 协议（0x100 - 和 & 0xFF）', () => {
  assert.strictEqual(lrc([0x01, 0x01]), 0xfe); // D1 D1 03 01 01 FE
  assert.strictEqual(lrc([0x03, 0x05]), 0xf8); // D0 D0 03 03 05 F8
  assert.strictEqual(lrc([0x12, 0x05, 0x01, 0x01, 0x00, 0x01]), 0xe6); // 电源开机
});

test('crc16 返回 16 位整数且结果确定（5A/A5 兼容帧）', () => {
  const a = crc16([0x01, 0x02, 0x03]);
  assert.ok(Number.isInteger(a) && a >= 0 && a <= 0xffff);
  assert.strictEqual(a, crc16([0x01, 0x02, 0x03]));
});

test('电源开机：buildFrame 生成 combo 帧，与期望帧一致 → PASS', () => {
  const rule = byId['power-on'];
  const frame = buildFrame({ rule });
  assert.strictEqual(frame, 'D1 D1 07 12 05 01 01 00 01 E6');
  assert.strictEqual(parseHex(frame).length, 10);
  const res = compare({
    dispatchJson: { cmd: 'control', payload: { feature: 'power', action: 'on' }, seq: 3 },
    deviceFrame: frame,
    rule,
  });
  assert.strictEqual(res.result, 'PASS');
  assert.deepStrictEqual(res.details, []);
});

test('动作错误 → FAIL，包含 L1 与 L2 差异', () => {
  const rule = byId['power-on'];
  const frame = buildFrame({ rule });
  const res = compare({
    dispatchJson: { payload: { feature: 'power', action: 'toggle' } },
    deviceFrame: frame,
    rule,
  });
  assert.strictEqual(res.result, 'FAIL');
  const layers = res.details.map((d) => d.layer);
  assert.ok(layers.includes('L1'), `应包含 L1 差异，实际: ${layers.join(',')}`);
  assert.ok(layers.includes('L2'), `应包含 L2 差异，实际: ${layers.join(',')}`);
});

test('LRC 被篡改 → FAIL（L3 + CHECKSUM）', () => {
  const rule = byId['power-on'];
  const frame = buildFrame({ rule });
  const bytes = parseHex(frame);
  bytes[bytes.length - 1] = 0x00; // 篡改 LRC
  const res = compare({
    dispatchJson: { payload: { feature: 'power', action: 'on' } },
    deviceFrame: toHex(bytes),
    rule,
  });
  assert.strictEqual(res.result, 'FAIL');
  assert.ok(res.details.some((d) => d.layer === 'L3'), '应包含 L3 差异');
  assert.ok(res.details.some((d) => d.status === 'CHECKSUM'), 'LRC 应报错');
});

test('帧头错误（D1 D1 → D0 D0）→ FAIL（L3 帧头不匹配）', () => {
  const rule = byId['power-on'];
  const frame = buildFrame({ rule });
  const bytes = parseHex(frame);
  bytes[0] = 0xd0;
  bytes[1] = 0xd0;
  const res = compare({
    dispatchJson: { payload: { feature: 'power', action: 'on' } },
    deviceFrame: toHex(bytes),
    rule,
  });
  assert.strictEqual(res.result, 'FAIL');
  assert.ok(
    res.details.some((d) => d.fieldPath === 'frame.head'),
    '应报帧头不匹配'
  );
});

test('基础协议：已配网已联网（D0 D0 上行帧）→ PASS', () => {
  const rule = byId['network-status-connected'];
  const frame = buildFrame({ rule });
  assert.strictEqual(frame, 'D0 D0 03 03 05 F8');
  const res = compare({
    dispatchJson: { payload: { feature: 'network', action: 'connected' } },
    deviceFrame: frame,
    rule,
  });
  assert.strictEqual(res.result, 'PASS');
});

test('5A/A5 兼容帧：format=5A-A5 仍可生成并比对', () => {
  const rule = {
    cmdCode: 'legacy-a5',
    feature: 'query',
    action: 'allProperties',
    cmdField: '30 07',
    dataHex: '30 07 02 00 01',
    expectedFrame: '5A 02 xx 02 C0 00 00 nn nn 30 07 02 00 01 xx xx A5',
    frameSpec: { format: '5A-A5', checksum: 'CRC16', version: '02' },
  };
  const frame = buildFrame({ rule, seq: 3 });
  assert.ok(frame.startsWith('5A '));
  const res = compare({
    dispatchJson: { payload: { feature: 'query', action: 'allProperties' } },
    deviceFrame: frame,
    rule,
  });
  assert.strictEqual(res.result, 'PASS');

  const bytes = parseHex(frame);
  bytes[4] = 0xc1; // 控制位 C0 → C1
  const bad = compare({
    dispatchJson: { payload: { feature: 'query', action: 'allProperties' } },
    deviceFrame: toHex(bytes),
    rule,
  });
  assert.strictEqual(bad.result, 'FAIL');
  assert.ok(bad.details.some((d) => d.status === 'CHECKSUM'), 'CRC16 应报错');
});

test('非法十六进制帧 → PARSE_ERROR', () => {
  const rule = byId['network-status-query'];
  const res = compare({ dispatchJson: null, deviceFrame: 'D1 D1 0G 02 01', rule });
  assert.strictEqual(res.result, 'FAIL');
  assert.strictEqual(res.details[0].status, 'PARSE_ERROR');
});

test('帧长不符 → MISMATCH', () => {
  const rule = byId['network-status-query'];
  const frame = buildFrame({ rule });
  const res = compare({ dispatchJson: null, deviceFrame: `${frame} 00`, rule });
  assert.strictEqual(res.result, 'FAIL');
  assert.ok(res.details.some((d) => d.status === 'MISMATCH'));
});

test('规则导入：示例文件 11 条规则、0 错误、可生成 INSERT', () => {
  const result = importRules(sample);
  assert.strictEqual(result.protocol.version, 'v1.0');
  assert.strictEqual(result.commands.length, 11);
  assert.strictEqual(result.errors.length, 0);
  const sql = toInsertSql(result);
  assert.ok(sql.includes('INSERT INTO protocol_command'));
  assert.ok(sql.includes('network-config'));
  assert.ok(sql.includes('power-on'));
});

test('规则导入：缺字段的规则被拒绝并记录错误', () => {
  const bad = { commands: [{ cmdCode: 'bad-rule', cmdField: '12' }] };
  const result = importRules(bad);
  assert.strictEqual(result.commands.length, 0);
  assert.ok(result.errors.some((e) => e.includes('expectedFrame')));
});
