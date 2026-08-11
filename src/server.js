'use strict';

require('dotenv').config();

const config = require('./config');
const logger = require('./logger');
const { getPool, closePool } = require('./db');
const { createApp } = require('./app');
const { buildServices } = require('./services');
const { startJobs } = require('./jobs/retryJobs');

async function main() {
  const db = await getPool();
  logger.info('数据库连接成功: %s/%s', config.db.server, config.db.database);

  const services = buildServices();
  const app = createApp({ db, services });
  const server = app.listen(config.port, () => {
    logger.info('AI 语音唤醒测试系统已启动: http://localhost:%d', config.port);
  });

  const jobs = startJobs({ db, services, config });
  logger.info(
    '定时任务已启动（H5 重试: %s，用例超时回收: %s，数据保留: %s/%d天）',
    config.jobs.retryCron,
    config.jobs.recycleCron,
    config.retention.cron,
    config.retention.days
  );

  const shutdown = async () => {
    logger.info('正在关闭服务…');
    jobs.stop();
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  logger.error('服务启动失败: %s', err.stack || err.message);
  process.exit(1);
});
