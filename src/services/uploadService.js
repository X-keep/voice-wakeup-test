'use strict';

const uploadRepo = require('../db/repos/uploadRepo');
const { createH5Uploader } = require('./h5Uploader');
const cryptoUtil = require('./cryptoUtil');
const config = require('../config');
const logger = require('../logger');

function createUploadService(deps = {}) {
  const repo = deps.repo || uploadRepo;
  const h5 = deps.h5Uploader || createH5Uploader();
  const cfg = deps.config || config;
  const log = deps.logger || logger;

  function backoffMs(retryIndex) {
    return Math.min(cfg.h5.baseBackoffMs * 2 ** retryIndex, 60 * 60 * 1000);
  }

  /** 入队（不执行上传），返回 uploadId；已存在活跃行时返回 null */
  async function enqueue(db, recordId, targetName) {
    return repo.enqueue(db, recordId, targetName || cfg.h5.defaultTarget, cfg.h5.maxRetries);
  }

  /** 事务提交后调用：异步执行单次上传，失败由定时任务重试 */
  async function enqueueBestEffort(db, recordId, targetName) {
    if (!cfg.h5.enabled) return null;
    try {
      const uploadId = await enqueue(db, recordId, targetName);
      if (uploadId != null) {
        processUpload(db, uploadId).catch((err) => {
          log.warn('H5 上传执行异常 uploadId=%s: %s', uploadId, err.message);
        });
      }
    } catch (err) {
      log.warn('H5 上传入队失败 recordId=%s: %s', recordId, err.message);
    }
    return null;
  }

  async function processUpload(db, uploadId) {
    const row = await repo.getUpload(db, uploadId);
    if (!row) return { skipped: true, reason: 'not_found' };
    if (!row.target_enabled) return { skipped: true, reason: 'target_disabled' };

    let authConfig = {};
    if (row.auth_config_encrypted) {
      try {
        const decrypted = cryptoUtil.decrypt(row.auth_config_encrypted, cfg.h5.credKey);
        if (decrypted) authConfig = JSON.parse(decrypted);
      } catch (err) {
        log.warn('解密 H5 鉴权配置失败 uploadId=%s: %s', uploadId, err.message);
      }
    }

    let fieldMapping = null;
    if (row.field_mapping) {
      try {
        fieldMapping = JSON.parse(row.field_mapping);
      } catch (err) {
        log.warn('解析字段映射失败 uploadId=%s: %s', uploadId, err.message);
      }
    }

    const payload = h5.buildPayload(row, fieldMapping);
    const { status, body } = await h5.postJson(row.target_url, payload, {
      auth: authConfig,
      timeoutMs: cfg.h5.timeoutMs,
    });

    const success = status >= 200 && status < 300;
    const retryCount = Number(row.retry_count || 0) + 1;
    await repo.updateState(db, uploadId, {
      status: success ? 'SUCCESS' : 'FAILED',
      response:
        typeof body === 'string'
          ? body.slice(0, 2000)
          : JSON.stringify(body).slice(0, 2000),
      retryCount,
      uploadedAt: success ? new Date() : null,
      nextRetryAt:
        success || retryCount >= cfg.h5.maxRetries
          ? null
          : new Date(Date.now() + backoffMs(retryCount - 1)),
    });
    return { ok: success, status, uploadId };
  }

  async function processPending(db, opts = {}) {
    const rows = await repo.listRetryable(db, {
      maxRetries: cfg.h5.maxRetries,
      now: opts.now || new Date(),
      limit: opts.limit || cfg.jobs.uploadBatchSize,
    });
    const results = [];
    for (const row of rows) {
      try {
        results.push(await processUpload(db, row.upload_id));
      } catch (err) {
        log.warn('上传处理异常 uploadId=%s: %s', row.upload_id, err.message);
        results.push({ ok: false, uploadId: row.upload_id, error: err.message });
      }
    }
    return results;
  }

  async function retryRecord(db, recordId) {
    const uploadId = await repo.forceRetry(db, recordId, cfg.h5.defaultTarget, cfg.h5.maxRetries);
    if (uploadId == null) return null;
    return processUpload(db, uploadId);
  }

  async function batchRetry(db, filters = {}) {
    const rows = await repo.listRetryable(db, {
      maxRetries: Number.MAX_SAFE_INTEGER,
      now: new Date(),
      limit: filters.limit || 100,
      statuses: Array.isArray(filters.status) ? filters.status : ['FAILED'],
    });
    const results = [];
    for (const row of rows) {
      try {
        await repo.resetForRetry(db, row.upload_id);
        results.push(await processUpload(db, row.upload_id));
      } catch (err) {
        log.warn('批量重传异常 uploadId=%s: %s', row.upload_id, err.message);
        results.push({ ok: false, uploadId: row.upload_id, error: err.message });
      }
    }
    return results;
  }

  async function listUploads(db, filters) {
    return repo.listUploads(db, filters);
  }

  return { enqueue, enqueueBestEffort, processUpload, processPending, retryRecord, batchRetry, listUploads };
}

module.exports = { createUploadService };
