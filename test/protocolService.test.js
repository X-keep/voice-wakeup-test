'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const { createProtocolService } = require('../src/services/protocolService');

const sample = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'scripts', 'sample-rules.json'), 'utf8')
);

test('协议导入：新增协议 + 示例指令全部入库', async () => {
  let protocolId = null;
  let inserted = 0;
  const repo = {
    async findProtocol() {
      return null;
    },
    async insertProtocol(_conn, p) {
      protocolId = 99;
      return protocolId;
    },
    async insertCommand(_conn, pid, cmd) {
      inserted += 1;
      return inserted;
    },
  };
  const service = createProtocolService({ repo });
  const result = await service.importRulesToDb(null, sample);
  assert.strictEqual(result.ok, true);
  assert.strictEqual(protocolId, 99);
  assert.strictEqual(inserted, sample.commands.length);
  assert.strictEqual(result.imported, sample.commands.length);
});

test('协议导入：重复指令跳过，不影响其他指令', async () => {
  let inserted = 0;
  const repo = {
    async findProtocol() {
      return { protocol_id: 1 };
    },
    async insertCommand(_conn, pid, cmd) {
      inserted += 1;
      if (inserted === 1) {
        const err = new Error('duplicate');
        err.number = 2627;
        throw err;
      }
      return inserted;
    },
  };
  const service = createProtocolService({ repo });
  const result = await service.importRulesToDb(null, sample);
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.imported, sample.commands.length - 1);
  assert.strictEqual(result.skipped, 1);
});

test('协议导入：规则缺失字段 → 422 错误清单，不入库', async () => {
  let inserted = 0;
  const repo = { async insertCommand() { inserted += 1; return inserted; } };
  const service = createProtocolService({ repo });
  const result = await service.importRulesToDb(null, { commands: [{ cmdCode: 'bad' }] });
  assert.strictEqual(result.ok, false);
  assert.ok(result.errors.length > 0);
  assert.strictEqual(inserted, 0);
});
