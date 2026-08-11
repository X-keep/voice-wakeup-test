'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { createCsvExporter } = require('../src/services/csvExporter');

function collect(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', (c) => chunks.push(c));
    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    stream.on('error', reject);
  });
}

function row(recordId) {
  return {
    record_id: recordId,
    protocol_name: 'Combo 通信协议',
    protocol_version: 'v1.0',
    feature_name: '腰靠控制-打开',
    voice_name: '标准女声',
    attempt_no: 1,
    wake_result: 'SUCCESS',
    wake_time_ms: 812,
    compare_result: 'PASS',
    diff_summary: 'payload.action:期望open ≠ 实际close',
    dispatch_json: '{"cmd":"control"}',
    device_frame: 'D1 D1 07 12 05 01 01 00 01 E6',
    device_name: 'SOFA-01',
    tester: '张三',
    created_at: new Date('2026-08-04T08:00:00.000Z'),
  };
}

test('CSV：输出 BOM + 表头 + 数据，中文不乱码', async () => {
  const repo = {
    async fetchRecordsPage(_db, _filters, lastId, limit) {
      if (lastId >= 1) return [];
      return [row(1)];
    },
  };
  const exporter = createCsvExporter({ repo, pageSize: 100 });
  const text = await collect(exporter.createCsvStream(null, {}));
  assert.ok(text.startsWith('\uFEFF'), '应以 UTF-8 BOM 开头');
  assert.ok(text.includes('"记录ID","协议名称","协议版本","功能标识","音色","第几次"'));
  assert.ok(text.includes('Combo 通信协议'));
  assert.ok(text.includes('张三'));
  assert.ok(text.includes('payload.action:期望open ≠ 实际close'));
});

test('CSV：分页游标读取，跨页数据完整', async () => {
  const all = [row(1), row(2), row(3)];
  const repo = {
    async fetchRecordsPage(_db, _filters, lastId, limit) {
      return all.filter((r) => r.record_id > lastId).slice(0, limit);
    },
  };
  const exporter = createCsvExporter({ repo, pageSize: 2 });
  const text = await collect(exporter.createCsvStream(null, {}));
  assert.ok(text.includes('记录ID'));
  const dataLines = text.trim().split('\n').slice(1);
  assert.strictEqual(dataLines.length, 3);
});

test('CSV：无数据时仍有 BOM 和表头', async () => {
  const repo = { async fetchRecordsPage() { return []; } };
  const exporter = createCsvExporter({ repo, pageSize: 100 });
  const text = await collect(exporter.createCsvStream(null, {}));
  assert.ok(text.startsWith('\uFEFF'));
  assert.ok(text.includes('记录ID'));
});
