'use strict';

const { createProtocolService } = require('./protocolService');
const { createVoiceService } = require('./voiceService');
const { createCaseService } = require('./caseService');
const { createRecordService } = require('./recordService');
const { createSummaryService } = require('./summaryService');
const { createStatisticsService } = require('./statisticsService');
const { createUploadService } = require('./uploadService');
const { createCsvExporter } = require('./csvExporter');
const { createH5Uploader } = require('./h5Uploader');
const { createRetentionService } = require('./retentionService');
const { createCorpusService } = require('./corpusService');

function buildServices(overrides = {}) {
  const h5Uploader = overrides.h5Uploader || createH5Uploader();
  const summary = overrides.summaryService || createSummaryService();
  const upload = overrides.uploadService || createUploadService({ h5Uploader });
  const protocols = overrides.protocolService || createProtocolService();
  const voices = overrides.voiceService || createVoiceService();
  const cases = overrides.caseService || createCaseService();
  const records =
    overrides.recordService ||
    createRecordService({ summaryService: summary, uploadService: upload });
  const statistics = overrides.statisticsService || createStatisticsService();
  const csv = overrides.csvExporter || createCsvExporter();
  const retention = overrides.retentionService || createRetentionService();
  const corpus = overrides.corpusService || createCorpusService();

  return { protocols, voices, cases, records, summary, statistics, upload, csv, h5Uploader, retention, corpus };
}

module.exports = { buildServices };
