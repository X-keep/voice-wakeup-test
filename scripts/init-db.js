'use strict';

/**
 * MySQL 初始化执行器（替代 sqlcmd）
 * 用法：npm run init-db
 */

require('dotenv').config();

const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('../src/config');

async function main() {
  const conn = await mysql.createConnection({
    host: config.db.server,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    multipleStatements: true,
    charset: 'utf8mb4',
  });
  const sql = fs.readFileSync(path.join(__dirname, 'init-db.sql'), 'utf8');
  await conn.query(sql);
  await conn.end();
  console.log('MySQL 初始化完成（数据库: %s）', config.db.database);
}

main().catch((err) => {
  console.error('初始化失败:', err.message);
  process.exit(1);
});
