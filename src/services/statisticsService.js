'use strict';

const statisticsRepo = require('../db/repos/statisticsRepo');

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function createStatisticsService(deps = {}) {
  const repo = deps.repo || statisticsRepo;

  function decorate(row) {
    const testCount = Number(row.test_count || 0);
    const successCount = Number(row.success_count || 0);
    const comparePassCount = Number(row.compare_pass_count || 0);
    return {
      id: row.protocol_id != null ? row.protocol_id : row.voice_id,
      name: row.protocol_name || row.voice_name,
      version: row.protocol_version || null,
      testCount,
      successCount,
      successRate: testCount ? round4(successCount / testCount) : null,
      avgWakeTimeMs: row.avg_wake_time_ms != null ? Number(row.avg_wake_time_ms) : null,
      comparePassCount,
      comparePassRate: testCount ? round4(comparePassCount / testCount) : null,
    };
  }

  async function getStatistics(db, query = {}) {
    const group = query.group === 'voice' ? 'voice' : 'protocol';
    const range = {
      start: query.start || null,
      end: query.end || null,
    };
    const rows = group === 'voice' ? await repo.groupByVoice(db, range) : await repo.groupByProtocol(db, range);
    return rows.map(decorate);
  }

  return { getStatistics };
}

module.exports = { createStatisticsService };
