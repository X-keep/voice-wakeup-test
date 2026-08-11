'use strict';

/**
 * H5 上传适配器（M5）
 * Q-03 对接文档缺失，先按通用 HTTP POST JSON 实现：
 *  - 地址/鉴权/字段映射全部来自 UploadTarget 配置（FR-07-04）
 *  - 支持 bearer / basic / 自定义 header 三种鉴权方式
 */

const DEFAULT_FIELDS = [
  'record_id',
  'protocol_name',
  'protocol_version',
  'feature_name',
  'voice_name',
  'attempt_no',
  'wake_result',
  'wake_time_ms',
  'compare_result',
  'dispatch_json',
  'device_frame',
  'device_name',
  'tester',
  'created_at',
];

function createH5Uploader(deps = {}) {
  const http = deps.http || require('http');
  const https = deps.https || require('https');
  const defaultTimeoutMs = deps.timeoutMs || 10000;

  function postJson(url, body, opts = {}) {
    return new Promise((resolve, reject) => {
      let u;
      try {
        u = new URL(url);
      } catch (err) {
        reject(new Error(`非法 URL: ${url}`));
        return;
      }
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        reject(new Error(`不支持的协议: ${u.protocol}`));
        return;
      }
      const lib = u.protocol === 'https:' ? https : http;
      const payload = JSON.stringify(body);
      const headers = {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(payload),
        ...opts.headers,
      };
      const auth = opts.auth && typeof opts.auth === 'object' ? opts.auth : {};
      if (auth.type === 'bearer' && auth.token) {
        headers.Authorization = `Bearer ${auth.token}`;
      } else if (auth.type === 'basic' && auth.username) {
        headers.Authorization = `Basic ${Buffer.from(
          `${auth.username}:${auth.password || ''}`
        ).toString('base64')}`;
      } else if (auth.type === 'header' && auth.key) {
        headers[auth.key] = String(auth.value || '');
      }

      const req = lib.request(
        u,
        {
          method: 'POST',
          headers,
          timeout: opts.timeoutMs || defaultTimeoutMs,
        },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            resolve({
              status: res.statusCode,
              body: Buffer.concat(chunks).toString('utf8'),
            });
          });
        }
      );
      req.on('timeout', () => req.destroy(new Error('请求超时')));
      req.on('error', (err) => reject(err));
      req.write(payload);
      req.end();
    });
  }

  /**
   * 按 field_mapping 生成上传载荷（默认字段名不变）
   * field_mapping: { "record_id": "id", "voice_name": "voice" } 表示字段重命名
   */
  function buildPayload(record, fieldMapping) {
    const map = fieldMapping && typeof fieldMapping === 'object' ? fieldMapping : {};
    const payload = {};
    for (const key of DEFAULT_FIELDS) {
      const targetKey = map[key] || key;
      let value = record[key] === undefined ? null : record[key];
      if (value != null && typeof value === 'object') value = JSON.stringify(value);
      payload[targetKey] = value;
    }
    const diffTarget = map.diff_summary || 'diff_summary';
    payload[diffTarget] = record.diff_summary || null;
    return payload;
  }

  return { postJson, buildPayload, DEFAULT_FIELDS };
}

module.exports = { createH5Uploader };
