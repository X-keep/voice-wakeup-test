'use strict';

const crypto = require('crypto');
const express = require('express');
const jwt = require('jsonwebtoken');

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function createAuthRouter({ config }) {
  const router = express.Router();

  router.post('/login', (req, res) => {
    const { username, password } = req.body || {};
    if (!safeEqual(username, config.auth.adminUser) || !safeEqual(password, config.auth.adminPassword)) {
      return res.status(401).json({ error: '用户名或密码错误' });
    }
    const token = jwt.sign(
      { role: 'admin', username },
      config.auth.adminJwtSecret,
      { expiresIn: config.auth.adminJwtExpiresIn }
    );
    res.json({ token, expiresIn: config.auth.adminJwtExpiresIn });
  });

  return router;
}

module.exports = { createAuthRouter };
