'use strict';

const mysql = require('mysql2/promise');
const config = require('../config');

let pool = null;

function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      host: config.db.server,
      port: config.db.port,
      database: config.db.database,
      user: config.db.user,
      password: config.db.password,
      waitForConnections: true,
      connectionLimit: config.db.connectionLimit,
      queueLimit: 0,
      charset: 'utf8mb4',
    });
    // 避免 GROUP_CONCAT 拼接差异明细被截断
    pool.on('connection', (conn) => {
      // 该事件回调拿到的是底层回调式连接，必须用回调风格
      conn.query('SET SESSION group_concat_max_len = 20000', () => {});
    });
  }
  return pool;
}

async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

/**
 * 事务助手：db 可以是连接池（自动取连接）或已存在的事务连接
 */
async function transaction(db, fn) {
  const isPool = typeof db.getConnection === 'function';
  const conn = isPool ? await db.getConnection() : db;
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try {
      await conn.rollback();
    } catch (_) {
      /* 回滚失败忽略 */
    }
    throw err;
  } finally {
    if (isPool) conn.release();
  }
}

module.exports = { getPool, closePool, transaction };
