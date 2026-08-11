'use strict';

const cron = require('node-cron');
const logger = require('../logger');

/**
 * 定时任务：
 *  - H5 上传失败重试（指数退避，next_retry_at 控制）
 *  - RUNNING 超时用例回收为 PENDING
 */
function startJobs({ db, services, config }) {
  const tasks = [];

  if (config.h5.enabled) {
    const retryTask = cron.schedule(config.jobs.retryCron, async () => {
      try {
        const results = await services.upload.processPending(db);
        if (results.length) {
          logger.info('H5 上传重试完成 %d 条', results.length);
        }
      } catch (err) {
        logger.error('H5 上传重试任务异常: %s', err.message);
      }
    });
    tasks.push(retryTask);
  }

  const recycleTask = cron.schedule(config.jobs.recycleCron, async () => {
    try {
      const staleBefore = new Date(Date.now() - config.jobs.caseTimeoutMs);
      const count = await services.cases.recycleStale(db, staleBefore);
      if (count) logger.info('回收超时用例 %d 个', count);
    } catch (err) {
      logger.error('用例超时回收任务异常: %s', err.message);
    }
  });
  tasks.push(recycleTask);

  if (config.retention.days > 0) {
    const retentionTask = cron.schedule(config.retention.cron, async () => {
      try {
        const result = await services.retention.cleanup(db);
        if (result.deletedRecords) {
          logger.info('数据保留清理完成（%d 天）: %j', config.retention.days, result);
        }
      } catch (err) {
        logger.error('数据保留清理任务异常: %s', err.message);
      }
    });
    tasks.push(retentionTask);
  }

  return {
    stop() {
      tasks.forEach((t) => t.stop());
    },
  };
}

module.exports = { startJobs };
