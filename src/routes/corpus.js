'use strict';

const express = require('express');

function createCorpusRouter({ services }) {
  const router = express.Router();

  router.get('/', async (req, res, next) => {
    try {
      const filters = {
        intent: req.query.intent || undefined,
        functionName: req.query.function || undefined,
        q: req.query.q || undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        offset: req.query.offset ? Number(req.query.offset) : undefined,
      };
      res.json(await services.corpus.list(req.app.locals.db, filters));
    } catch (err) {
      next(err);
    }
  });

  router.get('/stats', async (req, res, next) => {
    try {
      res.json(await services.corpus.stats(req.app.locals.db));
    } catch (err) {
      next(err);
    }
  });

  router.get('/options', async (req, res, next) => {
    try {
      const [intents, functions] = await Promise.all([
        services.corpus.listIntents(req.app.locals.db),
        services.corpus.listFunctions(req.app.locals.db),
      ]);
      res.json({ intents, functions });
    } catch (err) {
      next(err);
    }
  });

  router.post('/import', async (req, res, next) => {
    try {
      const result = await services.corpus.importItems(req.app.locals.db, req.body || {});
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createCorpusRouter };