'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { encrypt, decrypt } = require('../src/services/cryptoUtil');

test('AES-256-GCM 加解密往返一致', () => {
  const secret = 'a'.repeat(64); // 32 字节 hex
  const cipher = encrypt(JSON.stringify({ type: 'bearer', token: 'secret-token' }), secret);
  assert.ok(cipher);
  assert.strictEqual(
    decrypt(cipher, secret),
    JSON.stringify({ type: 'bearer', token: 'secret-token' })
  );
});

test('密钥不一致时解密失败（防篡改）', () => {
  const cipher = encrypt('hello', 'key-1');
  assert.throws(() => decrypt(cipher, 'key-2'));
});

test('空值返回 null；非法密文抛错', () => {
  assert.strictEqual(encrypt(null), null);
  assert.strictEqual(decrypt(null), null);
  assert.throws(() => decrypt('bad-format'));
});
