'use strict';

const express = require('express');

function createExportRouter({ services }) {
  const router = express.Router();

  router.get('/', async (req, res, next) => {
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
      };
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="voice-wakeup-records-${stamp}.csv"`
      );
      const stream = services.csv.createCsvStream(req.app.locals.db, filters);
      stream.on('error', next);
      stream.pipe(res);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createExportRouter };
