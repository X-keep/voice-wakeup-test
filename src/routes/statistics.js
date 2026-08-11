'use strict';

const express = require('express');

function createStatisticsRouter({ services }) {
  const router = express.Router();

  router.get('/', async (req, res, next) => {
    try {
      const query = {
        group: req.query.group || 'protocol',
        start: req.query.start || undefined,
        end: req.query.end || undefined,
      };
      res.json(await services.statistics.getStatistics(req.app.locals.db, query));
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createStatisticsRouter };
