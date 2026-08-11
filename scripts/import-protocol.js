'use strict';

/**
 * 协议规则导入命令行工具（M2）
 * 用法：node scripts/import-protocol.js [rules.json]
 * 默认读取 scripts/sample-rules.json，输出校验结果与 INSERT 语句。
 */

const fs = require('fs');
const path = require('path');
const { importRules, toInsertSql } = require('../src/services/protocolImporter');

const defaultFile = path.join(__dirname, 'sample-rules.json');
const file = process.argv[2] || defaultFile;

let payload;
try {
  payload = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (e) {
  console.error(`读取规则文件失败: ${file}`);
  console.error(e.message);
  process.exit(1);
}

const result = importRules(payload);

console.log(`规则文件: ${file}`);
console.log(`协议: ${result.protocol ? `${result.protocol.name} ${result.protocol.version}` : '（未提供）'}`);
console.log(`指令规则: ${result.commands.length} 条`);
console.log(`校验错误: ${result.errors.length} 条`);

if (result.errors.length) {
  result.errors.forEach((e) => console.log(`  ✗ ${e}`));
}

if (result.commands.length) {
  console.log('');
  console.log('--- 生成的 INSERT 语句 ---');
  console.log(toInsertSql(result));
}

if (result.errors.length > 0) process.exitCode = 1;
