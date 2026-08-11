'use strict';

const express = require('express');

function createCommandsRouter({ services }) {
  const router = express.Router();

  router.get('/', async (req, res, next) => {
    try {
      const filters = {
        protocolId: req.query.protocolId ? Number(req.query.protocolId) : undefined,
        featureId: req.query.featureId || undefined,
      };
      res.json(await services.protocols.listCommands(req.app.locals.db, filters));
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const { protocolId, ...rule } = req.body || {};
      const result = await services.protocols.addCommand(req.app.locals.db, protocolId, rule);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createCommandsRouter };
