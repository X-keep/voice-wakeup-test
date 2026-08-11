'use strict';

const voiceRepo = require('../db/repos/voiceRepo');

function createVoiceService(deps = {}) {
  const repo = deps.repo || voiceRepo;

  async function listVoices(db, filters = {}) {
    return repo.listVoices(db, { activeOnly: filters.activeOnly === true });
  }

  async function addVoice(db, input = {}) {
    if (!input.voiceName || typeof input.voiceName !== 'string') {
      const err = new Error('voiceName 必填');
      err.status = 422;
      throw err;
    }
    let paramsJson = null;
    if (input.params && typeof input.params === 'object') {
      paramsJson = JSON.stringify(input.params);
    } else if (typeof input.paramsJson === 'string') {
      paramsJson = input.paramsJson;
    }
    let voiceId;
    try {
      voiceId = await repo.insertVoice(db, {
        voiceName: input.voiceName,
        engine: input.engine || 'LOCAL_TTS',
        paramsJson,
        active: input.active !== false,
      });
    } catch (err) {
      if (err && (err.number === 2627 || err.number === 2601)) {
        const conflict = new Error('音色名称已存在');
        conflict.status = 409;
        throw conflict;
      }
      throw err;
    }
    return { voiceId, voiceName: input.voiceName };
  }

  /** 启用/停用音色（FR-02-01：音色清单维护） */
  async function updateActive(db, voiceId, active) {
    if (!Number.isInteger(voiceId) || voiceId < 1) {
      const err = new Error('voiceId 必须为正整数');
      err.status = 422;
      throw err;
    }
    if (typeof active !== 'boolean') {
      const err = new Error('active 必须为布尔值');
      err.status = 422;
      throw err;
    }
    const existing = await repo.getVoice(db, voiceId);
    if (!existing) return null;
    await repo.updateActive(db, voiceId, active);
    return { voiceId, active };
  }

  return { listVoices, addVoice, updateActive };
}

module.exports = { createVoiceService };
