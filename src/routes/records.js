'use strict';

const express = require('express');
const { deviceAuth, adminAuth } = require('../middleware/auth');

function createRecordsRouter({ services, config }) {
  const router = express.Router();
  const admin = adminAuth(config);
  const device = deviceAuth((req) => req.app.locals.db);

  router.post('/', device, async (req, res, next) => {
    try {
      const result = await services.records.createRecord(req.app.locals.db, req.body, req.device);
      res.status(result.duplicate ? 200 : 201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/', admin, async (req, res, next) => {
    try {
      const filters = {
        caseId: req.query.caseId ? Number(req.query.caseId) : undefined,
        protocolId: req.query.protocolId ? Number(req.query.protocolId) : undefined,
        voiceId: req.query.voiceId ? Number(req.query.voiceId) : undefined,
        deviceId: req.query.deviceId ? Number(req.query.deviceId) : undefined,
        tester: req.query.tester || undefined,
        wakeResult: req.query.wakeResult || undefined,
        compareResult: req.query.compareResult || undefined,
        start: req.query.start || undefined,
        end: req.query.end || undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        offset: req.query.offset ? Number(req.query.offset) : undefined,
      };
      res.json(await services.records.listRecords(req.app.locals.db, filters));
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', admin, async (req, res, next) => {
    try {
      const detail = await services.records.getRecordDetail(req.app.locals.db, Number(req.params.id));
      if (!detail) return res.status(404).json({ error: '记录不存在' });
      res.json(detail);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/upload', admin, async (req, res, next) => {
    try {
      const result = await services.upload.retryRecord(req.app.locals.db, Number(req.params.id));
      if (!result) return res.status(404).json({ error: '记录不存在或无可重传任务' });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createRecordsRouter };
