'use strict';

const express = require('express');

function createProtocolsRouter({ services }) {
  const router = express.Router();

  router.get('/', async (req, res, next) => {
    try {
      res.json(await services.protocols.listProtocols(req.app.locals.db));
    } catch (err) {
      next(err);
    }
  });

  router.post('/import', async (req, res, next) => {
    try {
      const result = await services.protocols.importRulesToDb(req.app.locals.db, req.body);
      res.status(result.ok ? 201 : 422).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createProtocolsRouter };
