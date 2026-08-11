'use strict';

const crypto = require('crypto');

const DEV_SECRET = 'voice-wakeup-dev-key';

function toKey(secret) {
  const s = secret || DEV_SECRET;
  if (/^[0-9a-fA-F]{64}$/.test(s)) return Buffer.from(s, 'hex');
  return crypto.createHash('sha256').update(String(s)).digest();
}

/** 加密为 "iv:tag:data" 三段 hex；空值返回 null */
function encrypt(text, secret) {
  if (text == null || text === '') return null;
  const key = toKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString('hex'), tag.toString('hex'), data.toString('hex')].join(':');
}

function decrypt(payload, secret) {
  if (!payload) return null;
  const parts = String(payload).split(':');
  if (parts.length !== 3) throw new Error('密文格式非法');
  const [ivHex, tagHex, dataHex] = parts;
  const key = toKey(secret);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]).toString('utf8');
}

module.exports = { encrypt, decrypt };
