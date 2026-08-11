'use strict';

const corpusRepo = require('../db/repos/corpusRepo');

function createCorpusService(deps = {}) {
  const repo = deps.repo || corpusRepo;

  async function importItems(db, input = {}) {
    const source = typeof input.source === 'string' ? input.source : '';
    const items = Array.isArray(input.items) ? input.items : [];
    const cleaned = [];
    const errors = [];
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i] || {};
      const phrase = typeof it.phrase === 'string' ? it.phrase.trim() : '';
      if (!phrase) {
        errors.push(`第 ${i + 1} 条缺少 phrase`);
        continue;
      }
      cleaned.push({
        seqNo: Number.isInteger(it.seq) ? it.seq : null,
        intent: it.intent != null ? String(it.intent) : null,
        functionName: it.function != null ? String(it.function) : null,
        actionName: it.action != null ? String(it.action) : null,
        phrase,
        seatSupported: it.seat != null ? String(it.seat) : null,
        replySound: it.reply != null ? String(it.reply) : null,
        remark: it.remark != null ? String(it.remark) : null,
        sourceFile: source || null,
      });
    }
    const inserted = cleaned.length ? await repo.insertMany(db, cleaned) : 0;
    return { imported: inserted, skipped: items.length - cleaned.length, errors };
  }

  async function list(db, filters = {}) {
    return repo.list(db, filters);
  }

  async function stats(db) {
    return repo.stats(db);
  }

  async function listIntents(db) {
    return repo.listIntents(db);
  }

  async function listFunctions(db) {
    return repo.listFunctions(db);
  }

  return { importItems, list, stats, listIntents, listFunctions };
}

module.exports = { createCorpusService };