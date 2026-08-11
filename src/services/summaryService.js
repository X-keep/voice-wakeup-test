'use strict';

const summaryRepo = require('../db/repos/summaryRepo');

function createSummaryService(deps = {}) {
  const repo = deps.repo || summaryRepo;
  return {
    async refresh(db, caseId) {
      return repo.refresh(db, caseId);
    },
    async getSummary(db, caseId) {
      return repo.getSummary(db, caseId);
    },
  };
}

module.exports = { createSummaryService };
