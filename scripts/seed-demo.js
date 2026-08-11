'use strict';

/**
 * 演示数据初始化（M3 联调用）
 * 前置：已执行 scripts/init-db.sql 建库建表
 * 用法：node scripts/seed-demo.js
 * 效果：导入示例协议规则 → 生成 2 条指令 × 2 个音色 = 4 个用例
 */

require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { getPool, closePool } = require('../src/db');
const { buildServices } = require('../src/services');

async function main() {
  const db = await getPool();
  const services = buildServices();

  const rules = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'sample-rules.json'), 'utf8')
  );
  const importResult = await services.protocols.importRulesToDb(db, rules);
  console.log('协议导入:', JSON.stringify(importResult, null, 2));

  const commands = await services.protocols.listCommands(db, {});
  const voices = await services.voices.listVoices(db, { activeOnly: true });
  const commandIds = commands.slice(0, 2).map((c) => c.command_id);
  const voiceIds = voices.slice(0, 2).map((v) => v.voice_id);

  const caseResult = await services.cases.generate(db, { commandIds, voiceIds });
  console.log('用例生成:', JSON.stringify(caseResult, null, 2));

  await closePool();
  console.log('演示数据初始化完成');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
