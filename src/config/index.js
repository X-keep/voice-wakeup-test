'use strict';

require('dotenv').config();

function int(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

const config = {
  env: process.env.NODE_ENV || 'development',
  port: int(process.env.PORT, 3000),
  bodyLimit: process.env.BODY_LIMIT || '10mb',
  db: {
    server: process.env.DB_HOST || 'localhost',
    port: int(process.env.DB_PORT, 3306),
    database: process.env.DB_NAME || 'VoiceWakeupTest',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    connectionLimit: int(process.env.DB_POOL_MAX, 10),
  },
  auth: {
    adminUser: process.env.ADMIN_USER || '123456',
    adminPassword: process.env.ADMIN_PASSWORD || '123456',
    adminJwtSecret: process.env.ADMIN_JWT_SECRET || 'dev-secret-change-me',
    adminJwtExpiresIn: process.env.ADMIN_JWT_EXPIRES_IN || '12h',
  },
  h5: {
    enabled: process.env.H5_UPLOAD_ENABLED === 'true',
    defaultTarget: process.env.H5_TARGET_NAME || 'H5 平台',
    maxRetries: int(process.env.H5_MAX_RETRIES, 5),
    baseBackoffMs: int(process.env.H5_BASE_BACKOFF_MS, 30000),
    timeoutMs: int(process.env.H5_TIMEOUT_MS, 10000),
    // 32 字节 hex 密钥，用于加密 UploadTarget.auth_config；留空则使用开发密钥
    credKey: process.env.H5_CRED_KEY || '',
  },
  jobs: {
    retryCron: process.env.RETRY_CRON || '*/5 * * * *',
    recycleCron: process.env.RECYCLE_CRON || '*/5 * * * *',
    caseTimeoutMs: int(process.env.CASE_TIMEOUT_MS, 30 * 60 * 1000),
    uploadBatchSize: int(process.env.UPLOAD_BATCH_SIZE, 20),
  },
  retention: {
    days: int(process.env.RETENTION_DAYS, 30),
    cron: process.env.RETENTION_CRON || '0 3 * * *',
  },
  csv: {
    pageSize: int(process.env.CSV_PAGE_SIZE, 500),
  },
};

module.exports = config;
