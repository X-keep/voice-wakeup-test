'use strict';

const { PassThrough } = require('stream');
const { stringify } = require('csv-stringify');
const recordRepo = require('../db/repos/recordRepo');
const config = require('../config');

/** 导出列固定（FR-08-03） */
const COLUMNS = [
  { key: 'record_id', header: '记录ID' },
  { key: 'protocol_name', header: '协议名称' },
  { key: 'protocol_version', header: '协议版本' },
  { key: 'feature_name', header: '功能标识' },
  { key: 'voice_name', header: '音色' },
  { key: 'attempt_no', header: '第几次' },
  { key: 'wake_result', header: '唤醒结果' },
  { key: 'wake_time_ms', header: '唤醒耗时(ms)' },
  { key: 'compare_result', header: '比对结果' },
  { key: 'diff_summary', header: '差异明细' },
  { key: 'dispatch_json', header: '下发JSON' },
  { key: 'device_frame', header: '设备帧' },
  { key: 'device_name', header: '设备' },
  { key: 'tester', header: '测试人' },
  { key: 'created_at', header: '测试时间' },
];

function createCsvExporter(deps = {}) {
  const repo = deps.repo || recordRepo;
  const pageSize = deps.pageSize || config.csv.pageSize;

  function toRow(record) {
    return {
      ...record,
      dispatch_json: record.dispatch_json != null ? record.dispatch_json : '',
      device_frame: record.device_frame != null ? record.device_frame : '',
      diff_summary: record.diff_summary || '',
      created_at:
        record.created_at instanceof Date
          ? record.created_at.toISOString()
          : String(record.created_at || ''),
    };
  }

  /**
   * 返回可读流：UTF-8 BOM + 表头 + 数据（分页游标流式读取）
   */
  function createCsvStream(db, filters = {}) {
    const pass = new PassThrough();
    pass.write('\uFEFF');
    const stringifier = stringify({ columns: COLUMNS, header: true, quoted_string: true });
    stringifier.on('error', (err) => pass.destroy(err));
    stringifier.pipe(pass);

    (async () => {
      let lastId = 0;
      for (;;) {
        const page = await repo.fetchRecordsPage(db, filters, lastId, pageSize);
        for (const row of page) stringifier.write(toRow(row));
        if (page.length < pageSize) break;
        lastId = page[page.length - 1].record_id;
      }
      stringifier.end();
    })().catch((err) => {
      stringifier.destroy(err);
      pass.destroy(err);
    });

    return pass;
  }

  return { createCsvStream, COLUMNS };
}

module.exports = { createCsvExporter };
