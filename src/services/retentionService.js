'use strict';

const recordRepo = require('../db/repos/recordRepo');

/**
 * 数据保留服务（NFR-07 / Q-08：默认 30 天）。
 * 由定时任务调用，清理超期测试记录（含比对明细与 H5 上传记录）。
 */
function createRetentionService(deps = {}) {
  const repo = deps.recordRepo || recordRepo;

  async function cleanup(db, opts = {}) {
    const days = opts.days != null && opts.days > 0 ? opts.days : 30;
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    return repo.deleteBefore(db, cutoff);
  }

  return { cleanup };
}

module.exports = { createRetentionService };
