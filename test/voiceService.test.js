'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { createVoiceService } = require('../src/services/voiceService');

function fakeRepo(overrides = {}) {
  const voices = [
    { voice_id: 1, voice_name: '标准女声', active: 1 },
    { voice_id: 2, voice_name: '标准男声', active: 0 },
  ];
  return {
    listVoices: async () => voices,
    insertVoice: async () => 3,
    getVoice: async (conn, voiceId) => voices.find((v) => v.voice_id === voiceId) || null,
    updateActive: async (conn, voiceId, active) => {
      const v = voices.find((x) => x.voice_id === voiceId);
      if (!v) return false;
      v.active = active ? 1 : 0;
      return true;
    },
    ...overrides,
  };
}

test('updateActive：启用/停用并返回最新状态', async () => {
  const svc = createVoiceService({ repo: fakeRepo() });
  const disabled = await svc.updateActive(null, 1, false);
  assert.deepStrictEqual(disabled, { voiceId: 1, active: false });
  const enabled = await svc.updateActive(null, 2, true);
  assert.deepStrictEqual(enabled, { voiceId: 2, active: true });
});

test('updateActive：不存在的音色返回 null', async () => {
  const svc = createVoiceService({ repo: fakeRepo() });
  const result = await svc.updateActive(null, 999, true);
  assert.strictEqual(result, null);
});

test('updateActive：参数校验失败抛 422', async () => {
  const svc = createVoiceService({ repo: fakeRepo() });
  await assert.rejects(() => svc.updateActive(null, 0, true), (err) => err.status === 422);
  await assert.rejects(() => svc.updateActive(null, 1, 'yes'), (err) => err.status === 422);
});
