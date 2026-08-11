'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { createStatisticsService } = require('../src/services/statisticsService');

const rawProtocol = [
  {
    protocol_id: 1,
    protocol_name: 'Combo 通信协议',
    protocol_version: 'v1.0',
    test_count: 10,
    success_count: 8,
    avg_wake_time_ms: 812.5,
    compare_pass_count: 9,
  },
];

const rawVoice = [
  {
    voice_id: 10,
    voice_name: '标准女声',
    test_count: 5,
    success_count: 5,
    avg_wake_time_ms: null,
    compare_pass_count: 5,
  },
];

test('按协议统计：计算成功率/平均耗时/比对通过率', async () => {
  const repo = { groupByProtocol: async () => rawProtocol };
  const service = createStatisticsService({ repo });
  const rows = await service.getStatistics(null, { group: 'protocol' });
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].name, 'Combo 通信协议');
  assert.strictEqual(rows[0].version, 'v1.0');
  assert.strictEqual(rows[0].testCount, 10);
  assert.strictEqual(rows[0].successRate, 0.8);
  assert.strictEqual(rows[0].comparePassRate, 0.9);
  assert.strictEqual(rows[0].avgWakeTimeMs, 812.5);
});

test('按音色统计：空均值保持 null，满成功率 = 1', async () => {
  const repo = { groupByVoice: async () => rawVoice };
  const service = createStatisticsService({ repo });
  const rows = await service.getStatistics(null, { group: 'voice' });
  assert.strictEqual(rows[0].name, '标准女声');
  assert.strictEqual(rows[0].successRate, 1);
  assert.strictEqual(rows[0].avgWakeTimeMs, null);
});

test('默认按协议分组；无数据返回空数组', async () => {
  const repo = { groupByProtocol: async () => [] };
  const service = createStatisticsService({ repo });
  const rows = await service.getStatistics(null, {});
  assert.deepStrictEqual(rows, []);
});
