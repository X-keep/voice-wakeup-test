'use strict';

const express = require('express');

function createVoicesRouter({ services }) {
  const router = express.Router();

  router.get('/', async (req, res, next) => {
    try {
      res.json(
        await services.voices.listVoices(req.app.locals.db, {
          activeOnly: req.query.activeOnly === 'true',
        })
      );
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const result = await services.voices.addVoice(req.app.locals.db, req.body || {});
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', async (req, res, next) => {
    try {
      const result = await services.voices.updateActive(
        req.app.locals.db,
        Number(req.params.id),
        (req.body || {}).active
      );
      if (!result) return res.status(404).json({ error: '音色不存在' });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createVoicesRouter };
