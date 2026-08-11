'use strict';

const express = require('express');
const path = require('path');
const config = require('./config');
const { buildServices } = require('./services');
const { adminAuth } = require('./middleware/auth');
const { createAuthRouter } = require('./routes/auth');
const { createProtocolsRouter } = require('./routes/protocols');
const { createCommandsRouter } = require('./routes/commands');
const { createVoicesRouter } = require('./routes/voices');
const { createTestCasesRouter } = require('./routes/testCases');
const { createRecordsRouter } = require('./routes/records');
const { createUploadsRouter } = require('./routes/uploads');
const { createUploadTargetsRouter } = require('./routes/uploadTargets');
const { createCorpusRouter } = require('./routes/corpus');
const { createExportRouter } = require('./routes/export');
const { createStatisticsRouter } = require('./routes/statistics');
const logger = require('./logger');

function createApp(opts = {}) {
  const cfg = opts.config || config;
  const app = express();
  app.locals.config = cfg;
  app.locals.db = opts.db || null;
  app.locals.services = opts.services || buildServices();

  app.disable('x-powered-by');
  app.use(express.json({ limit: cfg.bodyLimit }));

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  const admin = adminAuth(cfg);
  app.use('/api/auth', createAuthRouter({ config: cfg }));
  // 注意：export.csv 需在 /api/records 之前挂载，避免被 /:id 吞掉
  app.use('/api/records/export.csv', admin, createExportRouter({ services: app.locals.services }));
  app.use('/api/protocols', admin, createProtocolsRouter({ services: app.locals.services }));
  app.use('/api/commands', admin, createCommandsRouter({ services: app.locals.services }));
  app.use('/api/voices', admin, createVoicesRouter({ services: app.locals.services }));
  app.use('/api/test-cases', createTestCasesRouter({ services: app.locals.services, config: cfg }));
  app.use('/api/records', createRecordsRouter({ services: app.locals.services, config: cfg }));
  app.use('/api/uploads', admin, createUploadsRouter({ services: app.locals.services }));
  app.use(
    '/api/upload-targets',
    admin,
    createUploadTargetsRouter({ services: app.locals.services, config: cfg })
  );
  app.use('/api/statistics', admin, createStatisticsRouter({ services: app.locals.services }));
  app.use('/api/corpus', admin, createCorpusRouter({ services: app.locals.services }));

  // 管理端 Web 界面（设计方案 §13）
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
  });

  app.use((req, res) => {
    res.status(404).json({ error: '接口不存在' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status >= 500) logger.error(err.stack || err.message);
    res.status(status).json({ error: status >= 500 ? '服务器内部错误' : err.message });
  });

  return app;
}

module.exports = { createApp };
