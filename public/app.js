/* Otome AI 前端：角色选择 → 会话 → 聊天 → 诊断 */
const $ = s => document.querySelector(s);
const state = { chars: [], game: '', sid: null, cid: null, cur: null, diagOpen: false,
                sending: false, presets: {}, serverDemo: true, active: 0 };

const API_KEY_STORE = 'otome_api_cfg';
const PRESETS_FALLBACK = {
  doubao:   {label:'豆包 · 火山引擎', endpoint:'https://ark.cn-beijing.volces.com/api/v3/chat/completions', model:'doubao-seed-character-260628'},
  kimi:     {label:'Kimi · Moonshot', endpoint:'https://api.moonshot.cn/v1/chat/completions', model:'kimi-k3'},
  deepseek: {label:'DeepSeek', endpoint:'https://api.deepseek.com/v1/chat/completions', model:'deepseek-chat'},
  zhipu:       {label:'智谱 · CharGLM-4（角色扮演专用）', endpoint:'https://open.bigmodel.cn/api/paas/v4/chat/completions', model:'charglm-4'},
  'zhipu-glm':   {label:'智谱 · GLM-4.7-Flash（免费）', endpoint:'https://open.bigmodel.cn/api/paas/v4/chat/completions', model:'glm-4.7-flash'},
  'zhipu-flash': {label:'智谱 · GLM-4-Flash（免费·稳）', endpoint:'https://open.bigmodel.cn/api/paas/v4/chat/completions', model:'glm-4-flash'},
  custom:   {label:'自定义 OpenAI 兼容端点', endpoint:'', model:''},
};
const getApiCfg = () => {
  try { return JSON.parse(localStorage.getItem(API_KEY_STORE) || 'null') || null; }
  catch { return null; }
};
const PROFILE_STORE = 'otome_profile';
const getProfile = () => {
  try {
    const p = JSON.parse(localStorage.getItem(PROFILE_STORE) || '{}');
    return (p && typeof p === 'object' && !Array.isArray(p)) ? p : {};
  } catch { return {}; }
};
const preset = k => state.presets[k] || PRESETS_FALLBACK[k] || PRESETS_FALLBACK.custom;

const api = async (path, opt) => {
  const r = await fetch(path, opt);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
  return d;
};
const post = (path, body) => api(path, {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)
});
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* ---------- 首页 ---------- */
async function init() {
  const d = await api('/api/characters');
  state.chars = d.characters;
  const games = [...new Set(state.chars.map(c => c.game))];
  state.game = games[0];
  $('#tabs').innerHTML = games.map((g, i) =>
    `<button class="tab ${g===state.game?'on':''}" style="--c:${['#a98be0','#e59ab8'][i%2]}" data-game="${esc(g)}">${esc(g)}</button>`).join('');
  $('#tabs').onclick = e => {
    const b = e.target.closest('.tab'); if (!b) return;
    state.game = b.dataset.game;
    [...$('#tabs').children].forEach(x => x.classList.toggle('on', x === b));
    renderCarousel();
  };
  $('#foot-stat').textContent = `${state.chars.length} 位角色 · ${state.chars.reduce((n, c) => n + (c.quotes || 0), 0)} 句原作台词 · 五层蒸馏运行时`;
  renderCarousel();

  const h = await api('/api/health');
  state.serverDemo = h.demo;
  state.presets = h.presets || PRESETS_FALLBACK;
  $('#btn-insight').onclick = () => showInsight(h.insight, h);
  renderApiState();
}

function renderCarousel() {
  const list = state.chars.filter(c => c.game === state.game);
  const box = $('#carousel');
  box.innerHTML = list.map((c, i) => `
    <article class="hero-card" style="--c:${c.color}" data-id="${c.id}" data-i="${i}">
      <img src="/assets/${c.id}.jpg" alt="${esc(c.name)} 氛围插画" loading="lazy">
      <div class="scrim"></div>
      <div class="card-frame"></div>
      <div class="card-deco">OTOME AI · CHARACTER FILE</div>
      <div class="card-body">
        <div class="card-no">CHARACTER ${String(i + 1).padStart(2, '0')} / ${String(list.length).padStart(2, '0')}</div>
        <h2 class="card-name">${esc(c.name)}</h2>
        <div class="card-en">${c.id}</div>
        <p class="card-tag">${esc(c.tagline)}</p>
        ${c.canon ? `<div class="card-canon"><span>官方元素</span>${esc(c.canon)}</div>` : ''}
        <div class="card-meta">
          <span class="chip">${c.quotes} 句原作台词</span>
          <span class="chip">语料 ${c.confidence}</span>
          ${c.strength ? `<span class="chip gold">语域 ${c.strength}</span>` : ''}
        </div>
        <button class="enter" data-id="${c.id}">进入对话　→</button>
      </div>
    </article>`).join('');
  $('#dots').innerHTML = list.map((_, i) => `<span class="dot" data-i="${i}"></span>`).join('');
  box.onscroll = () => {
    let best = 0, min = 1e9;
    const mid = box.getBoundingClientRect().left + box.clientWidth / 2;
    box.querySelectorAll('.hero-card').forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const d = Math.abs(r.left + r.width / 2 - mid);
      if (d < min) { min = d; best = i; }
    });
    setActive(best, list);
  };
  box.onclick = e => {
    const b = e.target.closest('.enter');
    if (b && !state.sending) openChat(b.dataset.id);
  };
  $('#dots').onclick = e => {
    const d = e.target.closest('.dot'); if (!d) return;
    scrollToCard(+d.dataset.i);
  };
  $('#nav-prev').onclick = () => scrollToCard(Math.max(0, state.active - 1));
  $('#nav-next').onclick = () => scrollToCard(Math.min(list.length - 1, state.active + 1));
  // 切换作品时必须把滚动归零，否则会保留上一组的卡位，出现
  // 「active 标在第一张、画面却停在第二张」的错位
  box.scrollLeft = 0;
  state.active = 0;
  requestAnimationFrame(() => setActive(0, list));
}

function scrollToCard(i) {
  const el = $('#carousel').querySelectorAll('.hero-card')[i];
  if (!el) return;
  const box = $('#carousel');
  box.scrollTo({left: el.offsetLeft - (box.clientWidth - el.clientWidth) / 2, behavior: 'smooth'});
}

function setActive(i, list) {
  state.active = i;
  $('#carousel').querySelectorAll('.hero-card').forEach((el, k) => el.classList.toggle('active', k === i));
  $('#dots').querySelectorAll('.dot').forEach((el, k) => el.classList.toggle('on', k === i));
  const c = list[i];
  if (c) {
    $('#ambient-glow').style.setProperty('--c', c.color);
    $('#dots').style.setProperty('--c', c.color);
  }
}

/* ---------- 自己接 API（优先于站点预置） ---------- */
function renderApiState() {
  const cfg = getApiCfg();
  const on = !!(cfg && cfg.api_key && cfg.endpoint);
  const bar = $('#status-bar');
  $('#btn-api').classList.toggle('on', on);
  if (on) {
    bar.className = 'status-bar';
    bar.textContent = `已启用自带 API · ${cfg.provider || 'custom'} / ${cfg.model || '自定义模型'}`
      + ' · 本次对话优先使用你的 Key，站点预置不再生效。';
  } else if (state.serverDemo) {
    bar.className = 'status-bar demo';
    bar.textContent = '演示模式 · 未配置 API Key，回复由本地语域模板生成，但完整跑通分层组装 / 拦截 / 漂移监控链路。点右上角 API 填入自己的 Key 即可接真实模型。';
  } else {
    bar.className = 'status-bar';
    bar.textContent = '已接入站点预置模型 · Key 仅存于服务端。点右上角 API 可用自己的 Key 覆盖。';
  }
  const s = $('#api-state');
  if (on) {
    s.className = 'api-state';
    s.innerHTML = `当前生效：<b>自带 API</b>（${esc(cfg.provider || 'custom')} · ${esc(cfg.model || '自定义')}）<br>优先级高于站点 <code>.env</code> 预置，清除后恢复站点配置。`;
  } else if (state.serverDemo) {
    s.className = 'api-state demo';
    s.innerHTML = '当前生效：<b>演示模式</b> · 站点未配置 Key，回复由本地语域模板生成。';
  } else {
    s.className = 'api-state server';
    s.innerHTML = '当前生效：<b>站点预置</b> · 保存自带配置后将自动覆盖。';
  }
}

function openApiModal() {
  const cfg = getApiCfg();
  const p = cfg?.provider || 'doubao';
  $('#api-provider').value = p;
  $('#api-key').value = cfg?.api_key || '';
  $('#api-endpoint').value = cfg?.endpoint || preset(p).endpoint;
  $('#api-model').value = cfg?.model || preset(p).model;
  $('#api-test').textContent = ''; $('#api-test').className = 'api-test';
  renderApiState();
  closeOverlays();
  $('#api-modal').classList.add('open');
}

function readApiForm() {
  return {
    provider: $('#api-provider').value,
    api_key: $('#api-key').value.trim(),
    endpoint: $('#api-endpoint').value.trim(),
    model: $('#api-model').value.trim(),
  };
}

async function saveApi() {
  const cfg = readApiForm();
  if (!cfg.api_key || !cfg.endpoint) {
    $('#api-test').className = 'api-test bad';
    $('#api-test').textContent = 'API Key 和 Endpoint 不能为空。';
    return;
  }
  if (!/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)/.test(cfg.endpoint)) {
    $('#api-test').className = 'api-test bad';
    $('#api-test').textContent = 'Endpoint 需为 https:// 或本机 http:// 地址。';
    return;
  }
  localStorage.setItem(API_KEY_STORE, JSON.stringify(cfg));
  renderApiState();
  $('#api-test').className = 'api-test ok';
  $('#api-test').textContent = '已保存并启用：之后的对话都优先使用你的 Key。';
  setTimeout(() => { if ($('#api-modal').classList.contains('open')) closeOverlays(); }, 700);
}

async function testApi() {
  const cfg = readApiForm();
  const box = $('#api-test');
  if (!cfg.api_key || !cfg.endpoint) {
    box.className = 'api-test bad'; box.textContent = '先填 API Key 和 Endpoint。'; return;
  }
  box.className = 'api-test'; box.textContent = '测试中…';
  try {
    const r = await post('/api/test', {api: cfg});
    if (r.ok) {
      box.className = 'api-test ok';
      box.textContent = `连接成功 · ${r.ms}ms · ${r.provider}/${r.model} · 模型回复「${r.echo}」`;
    } else {
      box.className = 'api-test bad'; box.textContent = '连接失败：' + r.error;
    }
  } catch (e) {
    box.className = 'api-test bad'; box.textContent = '连接失败：' + e.message;
  }
}

function clearApi() {
  localStorage.removeItem(API_KEY_STORE);
  // 回填当前厂商预置，否则 endpoint/model 留空，再点保存会被「不能为空」拦住
  const p = preset($('#api-provider').value);
  ['#api-key'].forEach(s => $(s).value = '');
  $('#api-endpoint').value = p.endpoint;
  $('#api-model').value = p.model;
  renderApiState();
  $('#api-test').className = 'api-test ok';
  $('#api-test').textContent = '已清除，恢复站点预置配置。';
}

/* ---------- 聊天 ---------- */
async function openChat(cid) {
  const c = state.chars.find(x => x.id === cid);
  state.cur = c;
  const savedProfile = getProfile();
  const d = await post('/api/session', {cid, profile: savedProfile});
  state.sid = d.sid; state.cid = cid;
  $('#chat').style.setProperty('--c', c.color);
  $('#chat-avatar').style.setProperty('--c', c.color);
  $('#chat-avatar').textContent = c.glyph;
  $('#chat-name').textContent = c.name;
  $('#chat-stage').textContent = `阶段：${savedProfile.stage_override || '初识'} · ${c.identity}`;
  $('#chat-head').style.background = `linear-gradient(90deg,${c.color}22,rgba(11,9,23,.8) 72%)`;
  $('#messages').innerHTML = `<div class="welcome"><strong>和 ${esc(c.name)} 聊聊</strong><span class="w-rule"></span>${esc(c.tagline)}<br>分层人设驱动，每轮做意图路由与生成后校验。</div>`;
  $('#diag-brief').textContent = '等待第一轮';
  $('#diag-body').innerHTML = '';
  $('#home').classList.remove('active'); $('#chat').classList.add('active');
  $('#input').focus();
}

function addMsg(text, who, html = false) {
  const el = document.createElement('div');
  el.className = 'msg' + (who === 'me' ? ' me' : '');
  const av = who === 'me' ? '' : `<span class="avatar" style="--c:${state.cur.color}">${esc(state.cur.glyph)}</span>`;
  el.innerHTML = `${av}<div><div class="bubble"></div></div>`;
  const bubble = el.querySelector('.bubble');
  if (html) bubble.innerHTML = text; else bubble.textContent = text;
  $('#messages').appendChild(el);
  $('#messages').scrollTop = $('#messages').scrollHeight;
  return el;
}

function renderDiag(g) {
  const d = g.debug || {};
  const attempts = Array.isArray(d.attempts) ? d.attempts : [];
  const v = d.verdict;
  $('#diag-brief').textContent = `${v} · ${d.score}/100 · ${d.intent || '未命中意图'}`;
  const rows = [
    ['意图', `${d.intent || '—（走兜底，不发场景层）'}${d.intent_score != null ? ' · ' + d.intent_score : ''}`],
    ['阶段', `${d.stage}（${d.stage_reason}） · ${d.confidence_level} 置信 · ${d.few_shot_pairs} 组示例`],
    ['判定', `<span class="verdict v-${v}">${v}</span> ${d.score}/100${attempts.length > 1 ? ' · 重写 ' + (attempts.length-1) + ' 次' : ''}${d.fallback_used ? ' · 已用兜底' : ''}`],
    ['语域', `system ${d.system_chars} 字 · 历史 ${d.history_messages} 条${d.summarized ? ' · 已压缩摘要' : ''}`],
    ['引擎', d.api_source === 'user'
      ? `<span class="api-source-tag">自带优先</span> ${esc(d.api_provider || '')} / ${esc(d.api_model || '')}`
      : (d.demo ? '演示模式 · 本地语域模板' : `站点预置 · ${esc(d.api_provider || '')}`)],
  ];
  if (d.flags && d.flags.length) rows.push(['标记', `<span class="flags">${d.flags.map(esc).join(' / ')}</span>`]);
  if (d.rewrite_hint) rows.push(['重写提示', esc(d.rewrite_hint)]);
  if (d.drift && (d.drift.cross || d.drift.drift || d.drift.generic))
    rows.push(['语域监护', `串味=${d.drift.cross} 漂移=${d.drift.drift} 通用腔=${d.drift.generic} · z=${d.drift.own_z}`]);
  const bars = d.dims ? `<div class="bars">${Object.entries(d.dims).map(([k, val]) => {
    const max = {'称呼与语域':20,'句式节奏':20,'情绪策略匹配':20,'第一人称与不越界':15,'边界守持':15,'不复读/不拼接':10}[k] || 20;
    return `<div class="bar"><span>${esc(k)}</span><div class="track"><div class="fill" style="width:${Math.min(100,val/max*100)}%"></div></div><span>${val}</span></div>`;
  }).join('')}</div>` : '';
  $('#diag-body').innerHTML = rows.map(([k, v]) => `<div class="drow"><b>${k}</b><div>${v}</div></div>`).join('') + bars;
}

async function send(text) {
  if (state.sending || !state.sid) return;
  state.sending = true; $('#btn-send').disabled = true;
  addMsg(text, 'me');
  const t = addMsg('<span class="typing"><i></i><i></i><i></i></span>', 'bot', true);
  try {
    const g = await post('/api/chat', {sid: state.sid, text, api: getApiCfg()});
    t.querySelector('.bubble').textContent = g.reply;
    const d = g.debug;
    const meta = [d.intent, d.stage, `${d.verdict} ${d.score}/100`].filter(Boolean).join(' · ');
    const m = document.createElement('div');
    m.className = 'meta'; m.textContent = meta;
    t.querySelector('.bubble').after(m);
    renderDiag(g);
    $('#chat-stage').textContent = `阶段：${g.state.stage} · 第 ${g.state.turns} 轮`;
  } catch (e) {
    t.querySelector('.bubble').textContent = '（出了点问题）' + e.message;
  } finally {
    state.sending = false; $('#btn-send').disabled = false;
    $('#messages').scrollTop = $('#messages').scrollHeight;
  }
}

/* ---------- 设置 / 弹层 ---------- */
function openDrawer() {
  const p = getProfile();
  $('#pf-nickname').value = p.nickname || '';
  $('#pf-address').value = p.address_pref || '';
  $('#pf-forbidden').value = (p.forbidden_topics || []).join(', ');
  $('#pf-stage').value = p.stage_override || '';
  $('#pf-diag').checked = localStorage.getItem('otome_diag') !== 'off';
  $('#drawer').classList.add('open');
}
function closeOverlays() {
  ['#drawer', '#modal', '#api-modal'].forEach(s => $(s).classList.remove('open'));
}

function showInsight(i, h) {
  const row = (k, v) => `<div class="info-row"><span>${k}</span><span>${v}</span></div>`;
  $('#modal-body').innerHTML = `
    <div class="info-title">运行环境</div>
    ${row('引擎', h.demo ? '演示模式（本地）' : h.provider + ' · ' + (h.model || ''))}
    ${row('角色 / 台词', h.characters + ' 位 / ' + i.quotes_total + ' 句')}
    <div class="info-title">验收基准</div>
    ${row('组装评测', i.evaluation.cases + ' 例 · ' + (i.evaluation.pass_rate*100).toFixed(0) + '% 通过')}
    ${row('held-out 盲测', i.blind_test.quotes + ' 句 · Top1 ' + (i.blind_test.top1_rate*100).toFixed(0) + '% / Top3 ' + (i.blind_test.top3_rate*100).toFixed(0) + '%')}
    ${row('随机基线', (i.blind_test.baseline*100).toFixed(0) + '%')}
    ${row('v1→v2 A/B', '约束覆盖 ' + i.ab.avg_coverage_v2 + ' 维 · ' + i.ab.avg_v2_chars + ' 字')}
    <div class="info-title">蒸馏资产</div>
    ${row('语域审计', i.fingerprints.pairs + ' 对组合 · ' + i.fingerprints.unique_total + ' 个独占意象')}
    ${row('补采工单', Object.entries(i.corpus_tickets || {}).map(([k,v])=>k+' '+v).join(' / '))}
    <p class="drawer-note">提示词级蒸馏，不是模型微调。角色 IP 归原作所有，仅作私人本地使用，请勿公开商用。</p>`;
  $('#modal').classList.add('open');
}

/* ---------- 事件 ---------- */
$('#btn-back').onclick = () => {
  // 返回首页即废弃当前会话：再进角色会新建，旧的留着只会累积在服务端内存里
  if (state.sid) post('/api/reset', {sid: state.sid}).catch(() => {});
  state.sid = null;
  $('#chat').classList.remove('active'); $('#home').classList.add('active');
};
$('#btn-settings').onclick = openDrawer;
$('#btn-api').onclick = openApiModal;
$('#btn-api-in-drawer').onclick = openApiModal;
$('#api-provider').onchange = e => {
  const p = preset(e.target.value);
  $('#api-endpoint').value = p.endpoint;
  $('#api-model').value = p.model;
};
$('#api-eye').onclick = () => {
  const k = $('#api-key');
  k.type = k.type === 'password' ? 'text' : 'password';
};
$('#api-save').onclick = saveApi;
$('#api-check').onclick = testApi;
$('#api-clear').onclick = clearApi;
document.querySelectorAll('[data-close]').forEach(x => x.onclick = closeOverlays);
$('#diag-toggle').onclick = () => { state.diagOpen = !state.diagOpen; $('#diag').classList.toggle('open', state.diagOpen); };
$('#composer').onsubmit = e => {
  e.preventDefault();
  const v = $('#input').value.trim();
  if (!v) return;
  $('#input').value = '';
  send(v);
};
$('#btn-save-pf').onclick = async () => {
  const p = {
    nickname: $('#pf-nickname').value.trim(),
    address_pref: $('#pf-address').value.trim(),
    forbidden_topics: $('#pf-forbidden').value.split(/[,，]/).map(s => s.trim()).filter(Boolean),
    stage_override: $('#pf-stage').value,
  };
  localStorage.setItem('otome_profile', JSON.stringify(p));
  localStorage.setItem('otome_diag', $('#pf-diag').checked ? 'on' : 'off');
  $('#diag').classList.toggle('hidden', !$('#pf-diag').checked);
  const msg = $('#pf-msg');
  try {
    // 服务端重启、会话过期时不能让抽屉卡住不关闭
    if (state.sid) await post('/api/profile', {sid: state.sid, ...p});
    if (msg) { msg.className = 'api-test ok'; msg.textContent = '设置已保存。'; }
  } catch (e) {
    if (msg) { msg.className = 'api-test bad'; msg.textContent = '本地已保存，但会话已失效：' + e.message; }
  }
  setTimeout(closeOverlays, 500);
};
$('#btn-reset').onclick = async () => {
  try {
    if (state.sid) await post('/api/reset', {sid: state.sid});
  } catch (e) { /* 会话已失效也要能重开 */ }
  closeOverlays();
  if (state.cid) await openChat(state.cid);
};
if (localStorage.getItem('otome_diag') === 'off') $('#diag').classList.add('hidden');
init().catch(e => { $('#status-bar').textContent = '初始化失败：' + e.message; });
