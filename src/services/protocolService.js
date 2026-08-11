'use strict';

const { importRules } = require('./protocolImporter');
const protocolRepo = require('../db/repos/protocolRepo');

function createProtocolService(deps = {}) {
  const repo = deps.repo || protocolRepo;

  async function importRulesToDb(db, payload) {
    const result = importRules(payload);
    if (result.errors.length) {
      return { ok: false, errors: result.errors, imported: 0, skipped: 0, inserted: [] };
    }

    let protocolId = null;
    if (result.protocol) {
      const existing = await repo.findProtocol(db, result.protocol.name, result.protocol.version);
      protocolId = existing ? existing.protocol_id : await repo.insertProtocol(db, result.protocol);
    }

    let imported = 0;
    let skipped = 0;
    const inserted = [];
    for (const command of result.commands) {
      try {
        const commandId = await repo.insertCommand(db, protocolId || 1, command);
        imported += 1;
        inserted.push({ commandId, cmdCode: command.cmdCode });
      } catch (err) {
        if (err && (err.number === 2627 || err.number === 2601 || /duplicate/i.test(err.message || ''))) {
          skipped += 1;
        } else {
          throw err;
        }
      }
    }
    return { ok: true, protocolId, imported, skipped, inserted, errors: [] };
  }

  async function listProtocols(db) {
    return repo.listProtocols(db);
  }

  async function listCommands(db, filters) {
    return repo.listCommands(db, filters);
  }

  async function addCommand(db, protocolId, rule) {
    if (!Number.isInteger(protocolId) || protocolId < 1) {
      const err = new Error('protocolId 必须为正整数');
      err.status = 422;
      throw err;
    }
    const result = importRules({ commands: [rule] });
    if (result.errors.length) {
      const err = new Error(result.errors.join('; '));
      err.status = 422;
      throw err;
    }
    const commandId = await repo.insertCommand(db, protocolId, result.commands[0]);
    return { commandId, command: result.commands[0] };
  }

  return { importRulesToDb, listProtocols, listCommands, addCommand };
}

module.exports = { createProtocolService };
