'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { createRetentionService } = require('../src/services/retentionService');

test('数据保留：按保留天数清理，返回删除统计', async () => {
  let receivedCutoff = null;
  const repo = {
    async deleteBefore(_conn, cutoff) {
      receivedCutoff = cutoff;
      return { deletedRecords: 3, deletedDetails: 4, deletedUploads: 1 };
    },
  };
  const service = createRetentionService({ recordRepo: repo });
  const result = await service.cleanup(null, { days: 30 });
  assert.strictEqual(result.deletedRecords, 3);
  assert.ok(receivedCutoff instanceof Date);
  const diffDays = (Date.now() - receivedCutoff.getTime()) / (24 * 60 * 60 * 1000);
  assert.ok(Math.abs(diffDays - 30) < 0.01, `cutoff 应约为 30 天前，实际 ${diffDays}`);
});

test('数据保留：未指定天数时默认 30 天', async () => {
  let receivedCutoff = null;
  const repo = {
    async deleteBefore(_conn, cutoff) {
      receivedCutoff = cutoff;
      return { deletedRecords: 0, deletedDetails: 0, deletedUploads: 0 };
    },
  };
  const service = createRetentionService({ recordRepo: repo });
  await service.cleanup(null);
  const diffDays = (Date.now() - receivedCutoff.getTime()) / (24 * 60 * 60 * 1000);
  assert.ok(Math.abs(diffDays - 30) < 0.01);
});
