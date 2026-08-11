'use strict';

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const deviceRepo = require('../db/repos/deviceRepo');

/**
 * 终端鉴权：Bearer <API Key>，库中只存 SHA-256 哈希（NFR-03）
 */
function deviceAuth(dbProvider) {
  return async function (req, res, next) {
    try {
      const header = req.headers.authorization || '';
      const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
      if (!token) return res.status(401).json({ error: '缺少 Authorization: Bearer <token>' });
      const db = typeof dbProvider === 'function' ? dbProvider(req) : dbProvider;
      const hash = crypto.createHash('sha256').update(token).digest('hex');
      const device = await deviceRepo.findByApiKeyHash(db, hash);
      if (!device) return res.status(401).json({ error: '无效的终端凭据' });
      req.device = device;
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** 管理端鉴权：JWT（登录接口签发） */
function adminAuth(cfg) {
  return function (req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) return res.status(401).json({ error: '缺少管理端令牌' });
    try {
      const payload = jwt.verify(token, cfg.auth.adminJwtSecret);
      req.admin = payload;
      next();
    } catch (err) {
      return res.status(401).json({ error: '令牌无效或已过期' });
    }
  };
}

module.exports = { deviceAuth, adminAuth };
