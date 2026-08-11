'use strict';

const express = require('express');
const cryptoUtil = require('../services/cryptoUtil');

function createUploadTargetsRouter({ services, config }) {
  const router = express.Router();
  const repo = require('../db/repos/uploadTargetRepo');

  router.get('/', async (req, res, next) => {
    try {
      res.json(await repo.listTargets(req.app.locals.db));
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const body = req.body || {};
      if (!body.name || !body.url) {
        return res.status(422).json({ error: 'name 和 url 必填' });
      }
      const authEncrypted = body.authConfig
        ? cryptoUtil.encrypt(JSON.stringify(body.authConfig), config.h5.credKey)
        : null;
      const targetId = await repo.insertTarget(req.app.locals.db, {
        name: body.name,
        url: body.url,
        authEncrypted,
        fieldMapping: body.fieldMapping ? JSON.stringify(body.fieldMapping) : null,
        enabled: body.enabled === true,
      });
      res.status(201).json({ targetId, name: body.name });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', async (req, res, next) => {
    try {
      const body = req.body || {};
      const targetId = Number(req.params.id);
      const existing = await repo.getTarget(req.app.locals.db, targetId);
      if (!existing) return res.status(404).json({ error: '目标不存在' });
      const merged = {
        name: body.name !== undefined ? body.name : existing.name,
        url: body.url !== undefined ? body.url : existing.url,
        authEncrypted: existing.auth_config_encrypted,
        fieldMapping: existing.field_mapping,
        enabled: body.enabled !== undefined ? body.enabled === true : existing.enabled === 1,
      };
      if (body.authConfig) {
        merged.authEncrypted = cryptoUtil.encrypt(
          JSON.stringify(body.authConfig),
          config.h5.credKey
        );
      }
      if (body.fieldMapping) {
        merged.fieldMapping = JSON.stringify(body.fieldMapping);
      }
      await repo.updateTarget(req.app.locals.db, targetId, merged);
      res.json({ ok: true, targetId });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createUploadTargetsRouter };
