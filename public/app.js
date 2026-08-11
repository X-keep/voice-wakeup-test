'use strict';

/* ---------- 基础工具 ---------- */

const state = {
  token: localStorage.getItem('vwt_token') || '',
  user: localStorage.getItem('vwt_user') || '',
  refreshTimer: null,
};

const $ = (sel) => document.querySelector(sel);

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

function fmtDate(v) {
  if (!v) return '-';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString('zh-CN', { hour12: false });
}

function fmtNum(v) {
  return v == null || v === '' ? '-' : String(v);
}

function pct(v) {
  return v == null ? '-' : (v * 100).toFixed(1) + '%';
}

function statusBadge(status) {
  const cls =
    {
      SUCCESS: 'badge-green',
      PASS: 'badge-green',
      DONE: 'badge-green',
      PENDING: 'badge-amber',
      RUNNING: 'badge-blue',
      FAILED: 'badge-red',
      FAIL: 'badge-red',
      MISMATCH: 'badge-red',
      MISSING: 'badge-amber',
      EXTRA: 'badge-amber',
      CHECKSUM: 'badge-red',
      PARSE_ERROR: 'badge-red',
    }[status] || 'badge-gray';
  return `<span class="badge ${cls}">${esc(status)}</span>`;
}

function onOffBadge(active) {
  return active
    ? '<span class="badge badge-green">启用</span>'
    : '<span class="badge badge-gray">停用</span>';
}

async function api(path, options = {}) {
  const opts = { ...options };
  opts.headers = { ...(options.headers || {}) };
  if (opts.body && typeof opts.body !== 'string') {
    opts.body = JSON.stringify(opts.body);
    opts.headers['Content-Type'] = 'application/json';
  }
  if (state.token) opts.headers.Authorization = 'Bearer ' + state.token;

  const res = await fetch(path, opts);
  if (res.status === 401 && !path.startsWith('/api/auth')) {
    logout(false);
    throw new Error('登录已过期，请重新登录');
  }
  const text = await res.text();
  let data = text;
  try {
    data = JSON.parse(text);
  } catch (_) {
    /* 保留原始文本 */
  }
  if (!res.ok) {
    const msg = (data && (data.error || data.message)) || `请求失败（${res.status}）`;
    throw new Error(msg);
  }
  return data;
}

/** 终端接口调用：使用设备 API Key（Bearer），与管理员 JWT 区分 */
function apiDevice(path, options = {}, deviceKey) {
  const opts = { ...options };
  opts.headers = { ...(options.headers || {}) };
  if (opts.body && typeof opts.body !== 'string') {
    opts.body = JSON.stringify(opts.body);
    opts.headers['Content-Type'] = 'application/json';
  }
  opts.headers.Authorization = 'Bearer ' + deviceKey;
  return fetch(path, opts).then(async (res) => {
    if (res.status === 204) return null;
    const text = await res.text();
    let data = text;
    try {
      data = JSON.parse(text);
    } catch (_) {
      /* 保留原始文本 */
    }
    if (!res.ok) {
      const msg = (data && (data.error || data.message)) || `请求失败（${res.status}）`;
      throw new Error(msg);
    }
    return data;
  });
}

function uuid() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
function toast(msg, type = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  $('#toast-root').appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

function openModal(title, bodyHtml) {
  $('#modal-root').innerHTML = `
    <div class="modal-overlay">
      <div class="modal">
        <div class="modal-head"><h3>${esc(title)}</h3><button class="btn" type="button" data-close>关闭</button></div>
        <div class="modal-body">${bodyHtml}</div>
      </div>
    </div>`;
  $('#modal-root').querySelector('[data-close]').addEventListener('click', closeModal);
  $('#modal-root').querySelector('.modal-overlay').addEventListener('click', (e) => {
    if (e.target.classList.contains('modal-overlay')) closeModal();
  });
}

function closeModal() {
  $('#modal-root').innerHTML = '';
}

/* ---------- 登录 / 退出 ---------- */

function logout(redirect = true) {
  clearInterval(state.refreshTimer);
  state.refreshTimer = null;
  state.token = '';
  state.user = '';
  localStorage.removeItem('vwt_token');
  localStorage.removeItem('vwt_user');
  if (redirect) location.hash = '#/login';
}

async function doLogin(e) {
  e.preventDefault();
  const username = $('#login-username').value.trim();
  const password = $('#login-password').value;
  const errBox = $('#login-error');
  errBox.classList.add('hidden');
  try {
    const data = await api('/api/auth/login', { method: 'POST', body: { username, password } });
    state.token = data.token;
    state.user = username;
    localStorage.setItem('vwt_token', data.token);
    localStorage.setItem('vwt_user', username);
    location.hash = '#/test';
  } catch (err) {
    errBox.textContent = err.message;
    errBox.classList.remove('hidden');
  }
}

/* ---------- 路由 ---------- */

const VIEWS = {
  dashboard: renderDashboard,
  cases: renderCases,
  corpus: renderCorpus,
  test: renderTest,
  records: renderRecords,
  report: renderReport,
  uploads: renderUploads,
  config: renderConfig,
};

function currentView() {
  const name = location.hash.replace(/^#\/?/, '');
  return VIEWS[name] ? name : null;
}

function showView() {
  clearInterval(state.refreshTimer);
  state.refreshTimer = null;

  document.querySelectorAll('.view').forEach((v) => v.classList.add('hidden'));
  document.querySelectorAll('header nav a').forEach((a) =>
    a.classList.toggle('active', a.getAttribute('href') === location.hash)
  );

  let name = currentView();
  if (!state.token || !name) {
    if (!name) location.hash = '#/login';
    name = 'login';
  }

  document.getElementById('app-header').classList.toggle('hidden', name === 'login');
  document.getElementById('view-' + name).classList.remove('hidden');
  if (name === 'login') return;

  $('#login-user').textContent = state.user;
  VIEWS[name]();

  if (name === 'records' && $('#rec-autorefresh').checked) {
    state.refreshTimer = setInterval(() => {
      try {
        renderRecords();
      } catch (_) {
        /* 忽略轮询错误 */
      }
    }, 5000);
  }
}

/* ---------- 统计 ---------- */

async function renderDashboard() {
  try {
    const q = new URLSearchParams();
    if ($('#stats-start').value) q.set('start', $('#stats-start').value);
    if ($('#stats-end').value) q.set('end', $('#stats-end').value);
    const [byProtocol, byVoice] = await Promise.all([
      api('/api/statistics?group=protocol&' + q.toString()),
      api('/api/statistics?group=voice&' + q.toString()),
    ]);
    $('#stats-protocol-body').innerHTML = byProtocol.length
      ? byProtocol
          .map(
            (r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.version || '-')}</td><td>${fmtNum(r.testCount)}</td><td>${pct(r.successRate)}</td><td>${fmtNum(r.avgWakeTimeMs)}</td><td>${pct(r.comparePassRate)}</td></tr>`
          )
          .join('')
      : '<tr><td colspan="6" class="muted">暂无数据</td></tr>';
    $('#stats-voice-body').innerHTML = byVoice.length
      ? byVoice
          .map(
            (r) => `<tr><td>${esc(r.name)}</td><td>${fmtNum(r.testCount)}</td><td>${pct(r.successRate)}</td><td>${fmtNum(r.avgWakeTimeMs)}</td><td>${pct(r.comparePassRate)}</td></tr>`
          )
          .join('')
      : '<tr><td colspan="5" class="muted">暂无数据</td></tr>';
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ---------- 用例 ---------- */

async function loadCaseOptions() {
  try {
    const [commands, voices] = await Promise.all([
      api('/api/commands'),
      api('/api/voices?activeOnly=true'),
    ]);
    const groups = {};
    for (const c of commands) {
      const key = `${c.protocol_name} ${c.protocol_version || ''}`;
      (groups[key] = groups[key] || []).push(c);
    }
    $('#gen-commands').innerHTML = Object.entries(groups)
      .map(
        ([name, list]) =>
          `<div class="group-title">${esc(name)}</div>` +
          list
            .map(
              (c) =>
                `<label><input type="checkbox" class="cmd-cb" value="${c.command_id}"> ${esc(c.feature_name)}${
                  c.action_name ? ' / ' + esc(c.action_name) : ''
                } <span class="muted">(${esc(c.cmd_code)})</span></label>`
            )
            .join('')
      )
      .join('');
    $('#gen-voices').innerHTML = voices.length
      ? voices
          .map((v) => `<label><input type="checkbox" class="voice-cb" value="${v.voice_id}"> ${esc(v.voice_name)}</label>`)
          .join('')
      : '<div class="muted">暂无音色，请先到「配置」页新增</div>';
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function renderCases() {
  loadCaseOptions();
  try {
    const q = new URLSearchParams();
    if ($('#cases-status').value) q.set('status', $('#cases-status').value);
    const rows = await api('/api/test-cases?' + q.toString());
    $('#cases-body').innerHTML = rows.length
      ? rows
          .map((r) => {
            const pctDone = Math.min(100, Math.round((r.done_times / r.target_times) * 100));
            const fillCls = r.status === 'DONE' ? 'done' : '';
            return `<tr>
              <td>${r.case_id}</td>
              <td>${esc(r.protocol_name)} <span class="muted">${esc(r.protocol_version || '')}</span></td>
              <td>${esc(r.feature_name)}${r.cmd_code ? ' <span class="muted">(' + esc(r.cmd_code) + ')</span>' : ''}</td>
              <td>${esc(r.voice_name)}</td>
              <td><span class="progress"><span class="progress-track"><span class="progress-fill ${fillCls}" style="width:${pctDone}%"></span></span>${r.done_times}/${r.target_times}</span></td>
              <td>${statusBadge(r.status)}</td>
              <td>${esc(r.assignee_device || r.device_id || '-')}</td>
              <td>${fmtDate(r.updated_at)}</td>
              <td><button class="btn" type="button" onclick="showCaseDetail(${r.case_id})">详情</button></td>
            </tr>`;
          })
          .join('')
      : '<tr><td colspan="9" class="muted">暂无用例</td></tr>';
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function generateCases() {
  const commandIds = [...document.querySelectorAll('.cmd-cb:checked')].map((cb) => Number(cb.value));
  const voiceIds = [...document.querySelectorAll('.voice-cb:checked')].map((cb) => Number(cb.value));
  if (!commandIds.length || !voiceIds.length) {
    toast('请至少选择一个指令和一个音色', 'error');
    return;
  }
  const targetTimes = Number($('#gen-target-times').value) || 5;
  const btn = $('#gen-submit');
  btn.disabled = true;
  try {
    const r = await api('/api/test-cases', {
      method: 'POST',
      body: { commandIds, voiceIds, targetTimes },
    });
    let msg = `生成 ${r.created.length} 个用例，跳过 ${r.skipped.length} 个`;
    if (r.errors && r.errors.length) msg += '；错误：' + r.errors.join('; ');
    toast(msg, r.errors && r.errors.length ? 'error' : '');
    renderCases();
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function showCaseDetail(id) {
  try {
    const d = await api('/api/test-cases/' + id);
    const s = d.summary;
    const summaryHtml = s
      ? `<div class="kv-grid">
          <div class="kv"><b>唤醒成功率</b>${pct(s.success_count / s.total)}</div>
          <div class="kv"><b>平均耗时</b>${fmtNum(s.avg_wake_time_ms)} ms</div>
          <div class="kv"><b>比对通过率</b>${pct(s.compare_pass_count / s.total)}</div>
          <div class="kv"><b>完成时间</b>${fmtDate(s.completed_at)}</div>
        </div>`
      : '<p class="muted">尚未生成汇总（完成 5 次后自动生成）</p>';
    const recs = d.recentRecords || [];
    const recHtml = recs.length
      ? `<table><thead><tr><th>记录ID</th><th>第几次</th><th>唤醒结果</th><th>耗时</th><th>比对</th><th>测试人</th><th>时间</th></tr></thead><tbody>` +
        recs
          .map(
            (r) =>
              `<tr><td>${r.record_id}</td><td>${r.attempt_no}</td><td>${statusBadge(r.wake_result)}</td><td>${fmtNum(r.wake_time_ms)}</td><td>${statusBadge(r.compare_result)}</td><td>${esc(r.tester || '-')}</td><td>${fmtDate(r.created_at)}</td></tr>`
          )
          .join('') +
        `</tbody></table>`
      : '<p class="muted">暂无记录</p>';
    openModal(
      `用例 #${d.case_id} · ${d.feature_name} / ${d.voice_name}`,
      `<div class="kv-grid">
        <div class="kv"><b>协议</b>${esc(d.protocol_name)} ${esc(d.protocol_version || '')}</div>
        <div class="kv"><b>功能</b>${esc(d.feature_name)} ${d.cmd_code ? '(' + esc(d.cmd_code) + ')' : ''}</div>
        <div class="kv"><b>状态</b>${statusBadge(d.status)}</div>
        <div class="kv"><b>进度</b>${d.done_times}/${d.target_times}</div>
        <div class="kv"><b>执行设备</b>${esc(d.assignee_device || d.device_id || '-')}</div>
      </div>
      <h4>汇总</h4>${summaryHtml}
      <h4>最近记录</h4>${recHtml}`
    );
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ---------- 记录 ---------- */

function recordQuery() {
  const q = new URLSearchParams({ limit: '200' });
  const set = (k, v) => {
    if (v) q.set(k, v);
  };
  set('protocolId', $('#rec-protocol').value);
  set('voiceId', $('#rec-voice').value);
  set('tester', $('#rec-tester').value.trim());
  set('wakeResult', $('#rec-wake').value);
  set('compareResult', $('#rec-compare').value);
  if ($('#rec-start').value) q.set('start', $('#rec-start').value.replace('T', ' '));
  if ($('#rec-end').value) q.set('end', $('#rec-end').value.replace('T', ' '));
  return q;
}

async function loadRecordFilterOptions() {
  try {
    const [protocols, voices] = await Promise.all([api('/api/protocols'), api('/api/voices')]);
    $('#rec-protocol').innerHTML =
      '<option value="">全部</option>' +
      protocols
        .map((p) => `<option value="${p.protocol_id}">${esc(p.name)} ${esc(p.version || '')}</option>`)
        .join('');
    $('#rec-voice').innerHTML =
      '<option value="">全部</option>' +
      voices.map((v) => `<option value="${v.voice_id}">${esc(v.voice_name)}</option>`).join('');
  } catch (err) {
    /* 过滤条件加载失败不阻塞主表 */
  }
}

async function renderRecords() {
  try {
    if (!$('#rec-protocol').options.length) loadRecordFilterOptions();
    const rows = await api('/api/records?' + recordQuery().toString());
    $('#records-body').innerHTML = rows.length
      ? rows
          .map(
            (r) => `<tr>
              <td>${r.record_id}</td>
              <td>${esc(r.protocol_name)} <span class="muted">${esc(r.protocol_version || '')}</span></td>
              <td>${esc(r.feature_name)}</td>
              <td>${esc(r.voice_name)}</td>
              <td>${r.attempt_no}</td>
              <td>${statusBadge(r.wake_result)}</td>
              <td>${fmtNum(r.wake_time_ms)}</td>
              <td>${statusBadge(r.compare_result)}</td>
              <td>${esc(r.device_name)}</td>
              <td>${esc(r.tester || '-')}</td>
              <td>${fmtDate(r.created_at)}</td>
              <td>
                <button class="btn" type="button" onclick="showRecordDetail(${r.record_id})">详情</button>
                <button class="btn" type="button" onclick="retryRecord(${r.record_id})">重传</button>
              </td>
            </tr>`
          )
          .join('')
      : '<tr><td colspan="12" class="muted">暂无记录</td></tr>';
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function showRecordDetail(id) {
  try {
    const d = await api('/api/records/' + id);
    const diff = d.compareDetails || [];
    const diffHtml = diff.length
      ? `<table><thead><tr><th>字段</th><th>期望</th><th>实际</th><th>状态</th><th>说明</th></tr></thead><tbody>` +
        diff
          .map(
            (x) =>
              `<tr><td>${esc(x.field_path)}</td><td>${esc(x.expected)}</td><td>${esc(x.actual)}</td><td>${statusBadge(x.status)}</td><td>${esc(x.message || '')}</td></tr>`
          )
          .join('') +
        `</tbody></table>`
      : '<p class="muted">无差异（PASS）</p>';
    openModal(
      `记录 #${d.record_id}`,
      `<div class="kv-grid">
        <div class="kv"><b>协议</b>${esc(d.protocol_name)} ${esc(d.protocol_version || '')}</div>
        <div class="kv"><b>功能</b>${esc(d.feature_name)}</div>
        <div class="kv"><b>音色</b>${esc(d.voice_name)}</div>
        <div class="kv"><b>第几次</b>${d.attempt_no}</div>
        <div class="kv"><b>唤醒结果</b>${statusBadge(d.wake_result)}</div>
        <div class="kv"><b>耗时</b>${fmtNum(d.wake_time_ms)} ms</div>
        <div class="kv"><b>比对结果</b>${statusBadge(d.compare_result)}</div>
        <div class="kv"><b>设备</b>${esc(d.device_name)}</div>
        <div class="kv"><b>测试人</b>${esc(d.tester || '-')}</div>
        <div class="kv"><b>时间</b>${fmtDate(d.created_at)}</div>
      </div>
      <h4>比对差异</h4>${diffHtml}
      <h4>下发 JSON</h4><pre class="json">${esc(d.dispatch_json || '无')}</pre>
      <h4>设备帧</h4><pre class="json">${esc(d.device_frame || '无')}</pre>
      <h4>原始日志</h4><pre class="json">${esc(d.raw_log || '无')}</pre>
      <h4>差异摘要</h4><p>${esc(d.diff_summary || '无')}</p>`
    );
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function retryRecord(id) {
  try {
    await api('/api/records/' + id + '/upload', { method: 'POST' });
    toast('已触发记录 #' + id + ' 重传');
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function exportCsv(queryBuilder) {
  const q = (queryBuilder || recordQuery)();
  try {
    const res = await fetch('/api/records/export.csv?' + q.toString(), {
      headers: { Authorization: 'Bearer ' + state.token },
    });
    if (res.status === 401) {
      logout(false);
      toast('登录已过期，请重新登录', 'error');
      return;
    }
    if (!res.ok) {
      const text = await res.text();
      toast(text || '导出失败', 'error');
      return;
    }
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'voice-wakeup-records-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1000);
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ---------- 上传 ---------- */

async function renderUploads() {
  try {
    const q = new URLSearchParams();
    if ($('#uploads-status').value) q.set('status', $('#uploads-status').value);
    const rows = await api('/api/uploads?' + q.toString());
    $('#uploads-body').innerHTML = rows.length
      ? rows
          .map(
            (u) => `<tr>
              <td>${u.upload_id}</td>
              <td>${u.record_id}</td>
              <td>${esc(u.target)}</td>
              <td>${statusBadge(u.status)}</td>
              <td>${u.retry_count}</td>
              <td>${fmtDate(u.next_retry_at)}</td>
              <td>${fmtDate(u.uploaded_at)}</td>
              <td>${esc(u.device_name)}</td>
              <td>${u.case_id}</td>
              <td>${statusBadge(u.wake_result)}</td>
              <td>${statusBadge(u.compare_result)}</td>
            </tr>`
          )
          .join('')
      : '<tr><td colspan="11" class="muted">暂无上传记录</td></tr>';
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function batchRetry() {
  const btn = $('#uploads-batch');
  btn.disabled = true;
  try {
    const r = await api('/api/uploads/batch', { method: 'POST', body: { status: ['FAILED'], limit: 50 } });
    toast('批量重传完成：处理 ' + r.processed + ' 条');
    renderUploads();
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

/* ---------- 配置 ---------- */

async function renderConfig() {
  try {
    const [voices, protocols, targets] = await Promise.all([
      api('/api/voices'),
      api('/api/protocols'),
      api('/api/upload-targets'),
    ]);
    $('#voices-body').innerHTML = voices.length
      ? voices
          .map(
            (v) => `<tr>
              <td>${v.voice_id}</td>
              <td>${esc(v.voice_name)}</td>
              <td>${esc(v.engine)}</td>
              <td class="muted">${esc(v.params_json || '')}</td>
              <td>${onOffBadge(v.active)}</td>
              <td><button class="btn" type="button" onclick="toggleVoice(${v.voice_id}, ${v.active ? 'false' : 'true'})">${v.active ? '停用' : '启用'}</button></td>
            </tr>`
          )
          .join('')
      : '<tr><td colspan="6" class="muted">暂无音色</td></tr>';
    $('#protocols-body').innerHTML = protocols.length
      ? protocols
          .map(
            (p) =>
              `<tr><td>${p.protocol_id}</td><td>${esc(p.name)}</td><td>${esc(p.version)}</td><td>${esc(p.effective_date || '-')}</td><td>${esc(p.doc_source || '-')}</td><td>${p.command_count}</td></tr>`
          )
          .join('')
      : '<tr><td colspan="6" class="muted">暂无协议</td></tr>';
    $('#targets-body').innerHTML = targets.length
      ? targets
          .map(
            (t) =>
              `<tr><td>${t.target_id}</td><td>${esc(t.name)}</td><td class="muted">${esc(t.url)}</td><td class="muted">${esc(t.field_mapping || '')}</td><td>${onOffBadge(t.enabled)}</td></tr>`
          )
          .join('')
      : '<tr><td colspan="5" class="muted">暂无平台配置</td></tr>';
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function toggleVoice(id, active) {
  try {
    await api('/api/voices/' + id, { method: 'PATCH', body: { active } });
    toast('音色 #' + id + (active ? ' 已启用' : ' 已停用'));
    renderConfig();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function addVoice(e) {
  e.preventDefault();
  const name = $('#voice-name').value.trim();
  if (!name) return;
  let params = null;
  const paramsRaw = $('#voice-params').value.trim();
  if (paramsRaw) {
    try {
      params = JSON.parse(paramsRaw);
    } catch (_) {
      toast('引擎参数必须是合法 JSON', 'error');
      return;
    }
  }
  try {
    await api('/api/voices', {
      method: 'POST',
      body: {
        voiceName: name,
        engine: $('#voice-engine').value.trim() || 'LOCAL_TTS',
        params,
      },
    });
    $('#voice-name').value = '';
    $('#voice-engine').value = '';
    $('#voice-params').value = '';
    toast('音色已新增');
    renderConfig();
    loadCaseOptions();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function importProtocols() {
  const raw = $('#protocol-import').value.trim();
  if (!raw) {
    toast('请先粘贴协议规则 JSON', 'error');
    return;
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch (_) {
    toast('JSON 解析失败', 'error');
    return;
  }
  const btn = $('#protocol-import-btn');
  btn.disabled = true;
  try {
    const r = await api('/api/protocols/import', { method: 'POST', body });
    if (!r.ok) {
      toast('导入失败：' + (r.errors || []).join('; '), 'error');
    } else {
      toast(`导入成功：${r.imported} 条，跳过 ${r.skipped} 条`);
      renderConfig();
      loadCaseOptions();
    }
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function addTarget(e) {
  e.preventDefault();
  const name = $('#target-name').value.trim();
  const url = $('#target-url').value.trim();
  if (!name || !url) {
    toast('名称和地址必填', 'error');
    return;
  }
  const body = { name, url, enabled: $('#target-enabled').checked };
  const authRaw = $('#target-auth').value.trim();
  const mapRaw = $('#target-mapping').value.trim();
  try {
    if (authRaw) body.authConfig = JSON.parse(authRaw);
    if (mapRaw) body.fieldMapping = JSON.parse(mapRaw);
  } catch (_) {
    toast('鉴权/映射配置必须是合法 JSON', 'error');
    return;
  }
  try {
    await api('/api/upload-targets', { method: 'POST', body });
    $('#target-name').value = '';
    $('#target-url').value = '';
    $('#target-auth').value = '';
    $('#target-mapping').value = '';
    $('#target-enabled').checked = false;
    toast('平台配置已新增');
    renderConfig();
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ---------- 唤醒语料 ---------- */

async function renderCorpus() {
  try {
    const q = new URLSearchParams({ limit: '500' });
    if ($('#corpus-intent').value) q.set('intent', $('#corpus-intent').value);
    if ($('#corpus-function').value) q.set('function', $('#corpus-function').value);
    if ($('#corpus-q').value.trim()) q.set('q', $('#corpus-q').value.trim());
    const [rows, stats, opts] = await Promise.all([
      api('/api/corpus?' + q.toString()),
      api('/api/corpus/stats'),
      api('/api/corpus/options'),
    ]);
    $('#corpus-cards').innerHTML = [
      { label: '语料总数', value: stats.total },
      { label: '意图数', value: stats.intent_count },
      { label: '功能数', value: stats.function_count },
      { label: '当前筛选', value: rows.length },
    ]
      .map((c) => `<div class="stat-card"><span>${esc(c.label)}</span><b>${esc(String(c.value))}</b></div>`)
      .join('');

    const intentSel = $('#corpus-intent');
    if (intentSel.options.length <= 1) {
      intentSel.innerHTML =
        '<option value="">全部</option>' +
        (opts.intents || [])
          .map((x) => `<option value="${esc(x)}">${esc(x)}</option>`)
          .join('');
    }
    const funcSel = $('#corpus-function');
    if (funcSel.options.length <= 1) {
      funcSel.innerHTML =
        '<option value="">全部</option>' +
        (opts.functions || [])
          .map((x) => `<option value="${esc(x)}">${esc(x)}</option>`)
          .join('');
    }

    $('#corpus-body').innerHTML = rows.length
      ? rows
          .map(
            (r) => `<tr>
              <td>${r.corpus_id}</td>
              <td>${esc(r.intent || '-')}</td>
              <td>${esc(r.function_name || '-')}</td>
              <td>${esc(r.action_name || '-')}</td>
              <td class="phrase">${esc(r.phrase)}</td>
              <td>${r.seat_supported ? esc(r.seat_supported) : '-'}</td>
              <td>${esc(r.reply_sound || '-')}</td>
              <td title="${esc(r.remark || '')}">${esc((r.remark || '').slice(0, 30))}</td>
              <td><button class="btn" type="button" onclick="copyPhrase(this)">复制语料</button></td>
            </tr>`
          )
          .join('')
      : '<tr><td colspan="9" class="muted">暂无语料，请先导入</td></tr>';
  } catch (err) {
    toast(err.message, 'error');
  }
}

function copyPhrase(btn) {
  const phrase = btn.closest('tr').querySelector('.phrase').textContent;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(phrase).then(
      () => toast('已复制：' + phrase.slice(0, 20) + (phrase.length > 20 ? '…' : '')),
      () => toast('复制失败', 'error')
    );
  } else {
    toast('当前浏览器不支持自动复制', 'error');
  }
}

function toggleCorpusImport() {
  $('#corpus-import-box').classList.toggle('hidden');
}

async function importCorpus() {
  const raw = $('#corpus-import').value.trim();
  if (!raw) {
    toast('请粘贴语料 JSON', 'error');
    return;
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch (_) {
    toast('JSON 解析失败', 'error');
    return;
  }
  const btn = $('#corpus-import-btn');
  btn.disabled = true;
  try {
    const r = await api('/api/corpus/import', { method: 'POST', body });
    if (r.errors && r.errors.length) {
      toast('导入完成，但存在 ' + r.errors.length + ' 条错误：' + r.errors.slice(0, 3).join('; '), 'error');
    } else {
      toast('导入成功：' + r.imported + ' 条');
    }
    $('#corpus-import').value = '';
    renderCorpus();
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}
/* ---------- 测试执行（浏览器模拟终端） ---------- */

let testTask = null;
let testSession = [];

function renderTest() {
  renderTestSession();
}

function currentDeviceKey() {
  return $('#test-device').value;
}

async function claimTask() {
  const btn = $('#test-claim');
  btn.disabled = true;
  try {
    const task = await apiDevice('/api/test-cases/next', {}, currentDeviceKey());
    if (!task) {
      testTask = null;
      $('#test-task').innerHTML = '<span class="muted">暂无可领取任务：请先生成测试用例。</span>';
      $('#test-task-hint').innerHTML =
        '<button class="btn" type="button" onclick="location.hash=\'#/cases\'">去用例页生成</button>' +
        '<button class="btn btn-primary" type="button" onclick="quickCreateCases()">一键生成示例用例</button>';
      return;
    }
    testTask = task;
    $('#test-task').innerHTML = `
      <div class="kv-grid">
        <div class="kv"><b>用例 ID</b>#${task.caseId}</div>
        <div class="kv"><b>协议</b>${esc(task.protocolName)} ${esc(task.protocolVersion || '')}</div>
        <div class="kv"><b>功能</b>${esc(task.featureName)}</div>
        <div class="kv"><b>音色</b>${esc(task.voiceName)}</div>
        <div class="kv"><b>第几次</b>${task.attemptNo} / ${task.targetTimes}</div>
      </div>`;
    $('#test-task-hint').innerHTML = '';
    toast(`已领取用例 #${task.caseId}，第 ${task.attemptNo} 次`);
    genTestData();
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function quickCreateCases() {
  try {
    const [commands, voices] = await Promise.all([
      api('/api/commands'),
      api('/api/voices?activeOnly=true'),
    ]);
    if (!commands.length || !voices.length) {
      toast('暂无指令/音色：请先在「配置」页导入协议或新增音色', 'error');
      return;
    }
    let r = await api('/api/test-cases', {
      method: 'POST',
      body: { commandIds: [commands[0].command_id], voiceIds: voices.map((v) => v.voice_id), targetTimes: 5 },
    });
    if (!r.created.length) {
      // 全部组合已存在：新建演示音色保证有可测用例
      const v = await api('/api/voices', {
        method: 'POST',
        body: { voiceName: '演示音色-' + Date.now(), engine: 'DEMO', params: { note: '前端一键生成' } },
      });
      r = await api('/api/test-cases', {
        method: 'POST',
        body: { commandIds: [commands[0].command_id], voiceIds: [v.voiceId], targetTimes: 5 },
      });
    }
    toast(
      `已生成 ${r.created.length} 个示例用例` + (r.skipped.length ? `，跳过 ${r.skipped.length} 个已存在` : '')
    );
    $('#test-task-hint').innerHTML = '';
    claimTask();
  } catch (err) {
    toast(err.message, 'error');
  }
}
async function genTestData() {
  if (!testTask) {
    toast('请先领取任务', 'error');
    return;
  }
  const btn = $('#test-gen');
  btn.disabled = true;
  try {
    const d = await api(
      '/api/test-cases/' + testTask.caseId + '/expected-frame?seq=' + testTask.attemptNo
    );
    $('#test-json').value = JSON.stringify(d.dispatchJson, null, 2);
    $('#test-frame').value = d.frame;
    $('#test-time').value = 600 + testTask.attemptNo * 50;
    toast('已按模版规则生成下发 JSON 与设备帧（可修改后上报）');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function submitRecord() {
  if (!testTask) {
    toast('请先领取任务', 'error');
    return;
  }
  let dispatchJson = null;
  const jsonRaw = $('#test-json').value.trim();
  if (jsonRaw) {
    try {
      dispatchJson = JSON.parse(jsonRaw);
    } catch (_) {
      toast('下发 JSON 格式错误', 'error');
      return;
    }
  }
  const wakeTimeMs = Number($('#test-time').value);
  const phrase = $('#test-phrase').value.trim();
  const payload = {
    requestId: uuid(),
    caseId: testTask.caseId,
    attemptNo: testTask.attemptNo,
    wakeResult: $('#test-wake').value,
    wakeTimeMs: Number.isFinite(wakeTimeMs) && wakeTimeMs >= 0 ? wakeTimeMs : undefined,
    dispatchJson,
    deviceFrame: $('#test-frame').value.trim() || null,
    tester: $('#test-tester').value.trim() || undefined,
    rawLog: phrase ? JSON.stringify({ corpus: phrase }) : undefined,
  };
  const btn = $('#test-submit');
  btn.disabled = true;
  try {
    const r = await apiDevice('/api/records', { method: 'POST', body: payload }, currentDeviceKey());
    const rec = r.record || {};
    const stateBadge = r.duplicate
      ? '<span class="badge badge-amber">重复上报（幂等）</span>'
      : '<span class="badge badge-green">已入库</span>';
    let html = `<div class="kv-grid">
        <div class="kv"><b>状态</b>${stateBadge}</div>
        <div class="kv"><b>记录 ID</b>#${rec.record_id}</div>
        <div class="kv"><b>第几次</b>${rec.attempt_no}</div>
        <div class="kv"><b>比对结果</b>${statusBadge(rec.compare_result)}</div>
      </div>`;
    // 拉取完整记录详情：差异明细 + 原始日志
    try {
      const d = await api('/api/records/' + rec.record_id);
      const diff = d.compareDetails || [];
      const diffHtml = diff.length
        ? `<table><thead><tr><th>字段</th><th>期望</th><th>实际</th><th>状态</th><th>说明</th></tr></thead><tbody>` +
          diff
            .map(
              (x) =>
                `<tr><td>${esc(x.field_path)}</td><td>${esc(x.expected)}</td><td>${esc(x.actual)}</td><td>${statusBadge(x.status)}</td><td>${esc(x.message || '')}</td></tr>`
            )
            .join('') +
          `</tbody></table>`
        : '<p class="muted">无差异（PASS）</p>';
      html += `<h4 style="margin-top:10px">比对差异</h4>${diffHtml}`;
      if (d.raw_log) html += `<h4 style="margin-top:10px">原始日志（含语料）</h4><pre class="json">${esc(d.raw_log)}</pre>`;
    } catch (_) {
      if (rec.diff_summary) html += `<div class="diff-box">${esc(rec.diff_summary)}</div>`;
    }
    $('#test-result').innerHTML = html;

    // 会话记录
    let corpusPhrase = '-';
    try {
      corpusPhrase = payload.rawLog ? JSON.parse(payload.rawLog).corpus || '-' : '-';
    } catch (_) {
      /* ignore */
    }
    testSession.unshift({
      time: new Date().toLocaleString('zh-CN', { hour12: false }),
      caseId: testTask.caseId,
      attemptNo: testTask.attemptNo,
      phrase: corpusPhrase,
      wakeResult: payload.wakeResult,
      wakeTimeMs: payload.wakeTimeMs,
      compareResult: rec.compare_result,
      recordId: rec.record_id,
    });
    renderTestSession();

    toast(
      r.duplicate
        ? '重复上报（未重复计数）'
        : `记录 #${rec.record_id} 已入库，比对 ${rec.compare_result}`
    );
    if ($('#test-auto').checked && !r.duplicate) {
      setTimeout(() => claimTask(), 500);
    }
  } catch (err) {
    $('#test-result').innerHTML = `<div class="error">${esc(err.message)}</div>`;
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

function renderTestSession() {
  $('#test-session-body').innerHTML = testSession.length
    ? testSession
        .map(
          (s) => `<tr>
            <td>${esc(s.time)}</td>
            <td>#${s.caseId}</td>
            <td>${s.attemptNo}</td>
            <td>${esc(s.phrase)}</td>
            <td>${statusBadge(s.wakeResult)}</td>
            <td>${fmtNum(s.wakeTimeMs)}</td>
            <td>${statusBadge(s.compareResult)}</td>
            <td>${s.recordId}</td>
            <td><button class="btn" type="button" onclick="showRecordDetail(${s.recordId})">详情</button></td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="9" class="muted">尚无记录，完成上报后自动记录</td></tr>';
}

function resetTest() {
  testTask = null;
  $('#test-task').textContent = '点击「领取任务」获取待测用例；领取后按模版规则生成测试数据。';
  $('#test-task-hint').innerHTML = '';
  $('#test-json').value = '';
  $('#test-frame').value = '';
  $('#test-phrase').value = '';
  $('#test-result').textContent = '尚无上报';
  $('#test-time').value = '800';
}

/* ---------- 测试报告 ---------- */

let reportData = null;

function reportQuery() {
  const q = new URLSearchParams();
  if ($('#report-start').value) q.set('start', $('#report-start').value);
  if ($('#report-end').value) q.set('end', $('#report-end').value);
  return q;
}

function weightedRate(rows, key) {
  let total = 0;
  let hit = 0;
  for (const r of rows) {
    total += Number(r.testCount || 0);
    hit += Number(r[key] || 0);
  }
  return total ? hit / total : null;
}

async function renderReport() {
  try {
    const q = reportQuery();
    const [byProtocol, byVoice] = await Promise.all([
      api('/api/statistics?group=protocol&' + q.toString()),
      api('/api/statistics?group=voice&' + q.toString()),
    ]);

    const totalTests = byProtocol.reduce((s, r) => s + Number(r.testCount || 0), 0);
    const successRate = weightedRate(byProtocol, 'successCount');
    const passRate = weightedRate(byProtocol, 'comparePassCount');
    const times = byProtocol
      .map((r) => Number(r.avgWakeTimeMs))
      .filter((v) => Number.isFinite(v) && v > 0);
    const avgTime = times.length ? times.reduce((a, b) => a + b, 0) / times.length : null;

    $('#report-cards').innerHTML = [
      { label: '测试次数', value: String(totalTests) },
      { label: '唤醒成功率', value: pct(successRate) },
      { label: '平均耗时(ms)', value: avgTime == null ? '-' : avgTime.toFixed(1) },
      { label: '比对通过率', value: pct(passRate) },
    ]
      .map((c) => `<div class="stat-card"><span>${esc(c.label)}</span><b>${esc(c.value)}</b></div>`)
      .join('');

    $('#report-protocol-body').innerHTML = byProtocol.length
      ? byProtocol
          .map(
            (r) =>
              `<tr><td>${esc(r.name)}</td><td>${esc(r.version || '-')}</td><td>${fmtNum(r.testCount)}</td><td>${pct(r.successRate)}</td><td>${fmtNum(r.avgWakeTimeMs)}</td><td>${pct(r.comparePassRate)}</td></tr>`
          )
          .join('')
      : '<tr><td colspan="6" class="muted">暂无数据</td></tr>';
    $('#report-voice-body').innerHTML = byVoice.length
      ? byVoice
          .map(
            (r) =>
              `<tr><td>${esc(r.name)}</td><td>${fmtNum(r.testCount)}</td><td>${pct(r.successRate)}</td><td>${fmtNum(r.avgWakeTimeMs)}</td><td>${pct(r.comparePassRate)}</td></tr>`
          )
          .join('')
      : '<tr><td colspan="5" class="muted">暂无数据</td></tr>';

    // 已完成用例汇总（最近 50 个，逐个取汇总）
    const done = await api('/api/test-cases?status=DONE&limit=50');
    const doneRows = await Promise.all(
      done.map(async (c) => {
        try {
          const d = await api('/api/test-cases/' + c.case_id);
          return { ...c, summary: d.summary };
        } catch (_) {
          return { ...c, summary: null };
        }
      })
    );
    $('#report-cases-body').innerHTML = doneRows.length
      ? doneRows
          .map((c) => {
            const s = c.summary;
            return `<tr>
              <td>${c.case_id}</td>
              <td>${esc(c.protocol_name)} <span class="muted">${esc(c.protocol_version || '')}</span></td>
              <td>${esc(c.feature_name)}</td>
              <td>${esc(c.voice_name)}</td>
              <td>${c.done_times}/${c.target_times}</td>
              <td>${s ? pct(s.success_count / s.total) : '-'}</td>
              <td>${s ? fmtNum(s.avg_wake_time_ms) : '-'}</td>
              <td>${s ? pct(s.compare_pass_count / s.total) : '-'}</td>
              <td>${s ? fmtDate(s.completed_at) : fmtDate(c.updated_at)}</td>
            </tr>`;
          })
          .join('')
      : '<tr><td colspan="9" class="muted">暂无已完成用例</td></tr>';

    reportData = {
      byProtocol,
      byVoice,
      doneRows,
      totalTests,
      successRate,
      passRate,
      avgTime,
      start: $('#report-start').value,
      end: $('#report-end').value,
      generatedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
    };
  } catch (err) {
    toast(err.message, 'error');
  }
}

function downloadReport() {
  if (!reportData) {
    toast('请先点击「刷新」生成报告数据', 'error');
    return;
  }
  const d = reportData;
  const fmtPct = (v) => (v == null ? '-' : (v * 100).toFixed(1) + '%');
  const fmt = (v) => (v == null || v === '' ? '-' : String(v));
  const rangeText = d.start || d.end ? `${fmt(d.start)} ~ ${fmt(d.end)}` : '全部时间';
  const protoRows = d.byProtocol
    .map(
      (r) =>
        `<tr><td>${esc(r.name)}</td><td>${esc(r.version || '-')}</td><td>${fmt(r.testCount)}</td><td>${fmtPct(r.successRate)}</td><td>${fmt(r.avgWakeTimeMs)}</td><td>${fmtPct(r.comparePassRate)}</td></tr>`
    )
    .join('');
  const voiceRows = d.byVoice
    .map(
      (r) =>
        `<tr><td>${esc(r.name)}</td><td>${fmt(r.testCount)}</td><td>${fmtPct(r.successRate)}</td><td>${fmt(r.avgWakeTimeMs)}</td><td>${fmtPct(r.comparePassRate)}</td></tr>`
    )
    .join('');
  const caseRows = d.doneRows
    .map((c) => {
      const s = c.summary;
      return `<tr><td>${c.case_id}</td><td>${esc(c.protocol_name)} ${esc(c.protocol_version || '')}</td><td>${esc(c.feature_name)}</td><td>${esc(c.voice_name)}</td><td>${c.done_times}/${c.target_times}</td><td>${s ? fmtPct(s.success_count / s.total) : '-'}</td><td>${s ? fmt(s.avg_wake_time_ms) : '-'}</td><td>${s ? fmtPct(s.compare_pass_count / s.total) : '-'}</td><td>${s ? fmtDate(s.completed_at) : fmtDate(c.updated_at)}</td></tr>`;
    })
    .join('');
  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<title>AI 语音唤醒测试报告</title>
<style>
  body { font-family: "Microsoft YaHei", sans-serif; margin: 32px auto; max-width: 960px; color: #1f2937; }
  h1 { font-size: 22px; } h2 { font-size: 16px; margin-top: 28px; border-bottom: 1px solid #e5e7eb; padding-bottom: 6px; }
  .meta { color: #6b7280; font-size: 13px; margin-bottom: 24px; }
  .cards { display: flex; gap: 16px; flex-wrap: wrap; }
  .card { border: 1px solid #e5e7eb; border-radius: 8px; padding: 12px 18px; min-width: 140px; }
  .card span { color: #6b7280; font-size: 12px; } .card b { display: block; font-size: 20px; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 8px; }
  th, td { border: 1px solid #e5e7eb; padding: 6px 10px; text-align: left; }
  th { background: #f9fafb; }
</style>
</head>
<body>
<h1>AI 语音唤醒测试报告</h1>
<div class="meta">生成时间：${esc(d.generatedAt)}　统计范围：${esc(rangeText)}　（数据来源：VoiceWakeupTest 实时统计）</div>
<div class="cards">
  <div class="card"><span>测试次数</span><b>${d.totalTests}</b></div>
  <div class="card"><span>唤醒成功率</span><b>${fmtPct(d.successRate)}</b></div>
  <div class="card"><span>平均耗时(ms)</span><b>${d.avgTime == null ? '-' : d.avgTime.toFixed(1)}</b></div>
  <div class="card"><span>比对通过率</span><b>${fmtPct(d.passRate)}</b></div>
</div>
<h2>一、按协议统计</h2>
<table><thead><tr><th>协议</th><th>版本</th><th>测试次数</th><th>唤醒成功率</th><th>平均耗时(ms)</th><th>比对通过率</th></tr></thead><tbody>${protoRows}</tbody></table>
<h2>二、按音色统计</h2>
<table><thead><tr><th>音色</th><th>测试次数</th><th>唤醒成功率</th><th>平均耗时(ms)</th><th>比对通过率</th></tr></thead><tbody>${voiceRows}</tbody></table>
<h2>三、已完成用例汇总</h2>
<table><thead><tr><th>用例ID</th><th>协议</th><th>功能</th><th>音色</th><th>次数</th><th>成功率</th><th>平均耗时(ms)</th><th>比对通过率</th><th>完成时间</th></tr></thead><tbody>${caseRows}</tbody></table>
</body>
</html>`;
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'voice-wakeup-test-report-' + new Date().toISOString().slice(0, 10) + '.html';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}
/* ---------- 初始化 ---------- */

function init() {
  $('#login-form').addEventListener('submit', doLogin);
  $('#logout-btn').addEventListener('click', () => logout(true));
  $('#stats-refresh').addEventListener('click', renderDashboard);
  $('#cases-refresh').addEventListener('click', renderCases);
  $('#gen-submit').addEventListener('click', generateCases);
  $('#rec-filter').addEventListener('submit', (e) => {
    e.preventDefault();
    renderRecords();
  });
  $('#rec-export').addEventListener('click', () => exportCsv());
  $('#corpus-refresh').addEventListener('click', renderCorpus);
  $('#corpus-import-open').addEventListener('click', toggleCorpusImport);
  $('#corpus-import-btn').addEventListener('click', importCorpus);
  $('#corpus-q').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') renderCorpus();
  });
  $('#test-claim').addEventListener('click', claimTask);
  $('#test-reset').addEventListener('click', resetTest);
  $('#test-gen').addEventListener('click', genTestData);
  $('#test-submit').addEventListener('click', submitRecord);
  $('#report-refresh').addEventListener('click', renderReport);
  $('#report-csv').addEventListener('click', () => exportCsv(reportQuery));
  $('#report-download').addEventListener('click', downloadReport);
  $('#rec-autorefresh').addEventListener('change', showView);
  $('#uploads-refresh').addEventListener('click', renderUploads);
  $('#uploads-batch').addEventListener('click', batchRetry);
  $('#voice-add').addEventListener('submit', addVoice);
  $('#protocol-import-btn').addEventListener('click', importProtocols);
  $('#target-add').addEventListener('submit', addTarget);
  window.addEventListener('hashchange', showView);

  if (!location.hash) location.hash = '#/test';
  showView();
}

document.addEventListener('DOMContentLoaded', init);
