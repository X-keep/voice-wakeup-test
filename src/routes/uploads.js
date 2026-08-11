'use strict';

const express = require('express');

function createUploadsRouter({ services }) {
  const router = express.Router();

  router.get('/', async (req, res, next) => {
    try {
      const filters = {
        status: req.query.status || undefined,
        recordId: req.query.recordId ? Number(req.query.recordId) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        offset: req.query.offset ? Number(req.query.offset) : undefined,
      };
      res.json(await services.upload.listUploads(req.app.locals.db, filters));
    } catch (err) {
      next(err);
    }
  });

  router.post('/batch', async (req, res, next) => {
    try {
      const filters = {
        limit: (req.body || {}).limit ? Number(req.body.limit) : undefined,
        status: (req.body || {}).status,
      };
      const results = await services.upload.batchRetry(req.app.locals.db, filters);
      res.json({ processed: results.length, results });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createUploadsRouter };
