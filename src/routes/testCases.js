'use strict';

const express = require('express');
const { deviceAuth, adminAuth } = require('../middleware/auth');
const { buildFrame } = require('../services/compareEngine');

function createTestCasesRouter({ services, config }) {
  const router = express.Router();
  const admin = adminAuth(config);
  const device = deviceAuth((req) => req.app.locals.db);

  router.get('/', admin, async (req, res, next) => {
    try {
      const filters = {
        status: req.query.status || undefined,
        protocolId: req.query.protocolId ? Number(req.query.protocolId) : undefined,
        voiceId: req.query.voiceId ? Number(req.query.voiceId) : undefined,
        deviceId: req.query.deviceId ? Number(req.query.deviceId) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        offset: req.query.offset ? Number(req.query.offset) : undefined,
      };
      res.json(await services.cases.list(req.app.locals.db, filters));
    } catch (err) {
      next(err);
    }
  });

  router.post('/', admin, async (req, res, next) => {
    try {
      const result = await services.cases.generate(req.app.locals.db, req.body || {});
      res.status(result.errors.length ? 422 : 201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/next', device, async (req, res, next) => {
    try {
      const task = await services.cases.getNext(req.app.locals.db, req.device.device_id);
      if (!task) return res.status(204).end();
      res.json(task);
    } catch (err) {
      next(err);
    }
  });

  // 按模版规则生成测试数据（供前端“测试执行”使用）：期望帧 + 下发 JSON 样例
  router.get('/:id/expected-frame', admin, async (req, res, next) => {
    try {
      const caseId = Number(req.params.id);
      if (!Number.isInteger(caseId) || caseId < 1) {
        return res.status(400).json({ error: 'caseId 必须为正整数' });
      }
      const rule = await services.cases.getRuleJson(req.app.locals.db, caseId);
      if (!rule) return res.status(404).json({ error: '用例不存在或缺少指令规则' });
      const seq = Number(req.query.seq) || 1;
      let frame;
      try {
        frame = buildFrame({ rule, seq });
      } catch (err) {
        return res.status(422).json({ error: `无法按模版规则生成帧：${err.message}` });
      }
      res.json({
        caseId,
        attemptNo: seq,
        frame,
        dispatchJson: {
          cmd: 'control',
          payload: {
            feature: rule.feature != null ? rule.feature : rule.featureName || '',
            action: rule.action != null ? rule.action : rule.actionName || '',
          },
        },
      });
    } catch (err) {
      next(err);
    }
  });
  router.get('/:id', admin, async (req, res, next) => {
    try {
      const detail = await services.cases.getDetail(req.app.locals.db, Number(req.params.id));
      if (!detail) return res.status(404).json({ error: '用例不存在' });
      res.json(detail);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createTestCasesRouter };
