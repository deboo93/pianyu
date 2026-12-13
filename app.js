/* ============================================================
   片语 · 明信片交换 demo
   纯前端 + mock 数据，演示核心闭环：
   要地址 → 拍照上传正反面 → 主题识别 + 照片质检 → 寄出
   → 丢件预警 → 收到 → 片友撮合 → 明信片墙 + 信用画像
   ============================================================ */

// ---------- mock 数据 ----------
// 收片人池（点「要一个地址」时随机抽一个）
const RECIPIENTS = [
  { name: '阿澈', city: '成都', addr: '四川省成都市武侯区玉林街道 12 号', intro: '喜欢旅行和摄影，想收风景片', etaDays: 3 },
  { name: '南风', city: '西安', addr: '陕西省西安市碑林区书院门 8 号', intro: '收集古城主题明信片', etaDays: 4 },
  { name: '青禾', city: '杭州', addr: '浙江省杭州市西湖区南山路 3 号', intro: '喜欢手绘和节气主题', etaDays: 4 },
  { name: '阿泽', city: '武汉', addr: '湖北省武汉市武昌区昙华林 21 号', intro: '求一张热干面或长江大桥的片', etaDays: 3 },
  { name: '小满', city: '厦门', addr: '福建省厦门市思明区沙坡尾 5 号', intro: '喜欢海边的片', etaDays: 5 },
  { name: '白芷', city: '苏州', addr: '江苏省苏州市姑苏区平江路 17 号', intro: '想收园林、水乡主题', etaDays: 4 },
];

// 收到的片池（模拟收到；match = AI 算的契合度）
const INBOX = [
  { from: '北岛', city: '北京', text: '今天北京下了第一场雪，寄给你一片白。', c: ['#7f8c8d', '#bdc3c7'], match: 92 },
  { from: '夏眠', city: '厦门', text: '海风咸咸的，愿你也有一个明亮的夏天。', c: ['#2b8bb5', '#6bc1d9'], match: 68 },
  { from: '山茶', city: '上海', text: '梧桐叶落了，祝你秋天快乐。', c: ['#b3542f', '#e0a370'], match: 55 },
  { from: '云岫', city: '昆明', text: '这里四季如春，花一直开着。', c: ['#9c6b9e', '#d3a7d5'], match: 85 },
  { from: '长歌', city: '西安', text: '古城墙下的黄昏，想和你分享。', c: ['#8f5a3c', '#c8926a'], match: 74 },
  { from: '海盐', city: '青岛', text: '红瓦绿树，碧海蓝天，寄你一片海。', c: ['#1f6f8b', '#5aa7c4'], match: 60 },
];

// 全量城市（用于「点亮城市」）
const CITIES = [
  '北京','上海','广州','深圳','成都','杭州','西安','武汉','重庆',
  '厦门','青岛','长沙','南京','哈尔滨','拉萨','昆明','苏州','大理',
];

// 明信片主题（用于 AI 主题识别）
const THEMES = ['风景', '城市', '手绘', '节气', '旅行', '文创', '猫狗', '美食'];

// ---------- 状态 ----------
let state = {
  quota: 8,           // 剩余可寄额度
  currentMatch: null, // 当前待寄的匹配 {recipient, id}
  sent: [],           // 已寄出 {id, to, city, text, sentDay, etaDays, resent}
  received: [],       // 已收到 {from, city, text, c, liked}
  usedIdx: 0,         // 收件人池游标
  inboxIdx: 0,        // 收件箱游标
  frontImg: null,     // 明信片正面照片（dataURL）
  backImg: null,      // 明信片反面照片（dataURL）
  isAd: false,        // 演示开关：标为广告片
  frontTheme: null,   // AI 识别出的主题
  credit: 80,         // 信用分（决定额度上限）
  passedCount: 0,     // 通过质检寄出的次数
  violations: 0,      // 违规次数（空片/广告片）
  day: 0,             // 模拟经过的天数（用于丢件预警）
  penpals: [],        // 固定笔友 [{name, city, match}]
  pendingMatch: null, // 待确认的撮合建议
};

// ---------- 工具 ----------
const el = (id) => document.getElementById(id);

function makeId() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `PY-${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}-${String(Math.floor(Math.random()*900)+100)}`;
}

function grad(c) { return `linear-gradient(135deg, ${c[0]}, ${c[1]})`; }

function esc(s) {
  return String(s).replace(/[&<>"]/g, (m) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[m]));
}

// 信用等级
function creditGrade(score) {
  if (score >= 95) return { name: '优秀', cls: 'excellent' };
  if (score >= 80) return { name: '良好', cls: 'good' };
  if (score >= 60) return { name: '一般', cls: 'fair' };
  return { name: '待改善', cls: 'poor' };
}

// 信用 → 额度上限
function creditCap(score) {
  if (score >= 95) return 15;
  if (score >= 85) return 12;
  if (score >= 75) return 10;
  if (score >= 60) return 8;
  return 5;
}

// 寄出状态（丢件预警）
function sentStatus(s) {
  const elapsed = state.day - s.sentDay;
  if (elapsed >= s.etaDays) return { label: '⚠️ 可能丢失', cls: 'lost', lost: true };
  return { label: `🚚 在途 · 预计 ${s.etaDays} 天`, cls: 'transit', lost: false };
}

// 诚意检测（mock 模拟 AI 看照片：不代写、只把关）
function checkSincerity() {
  if (state.isAd) {
    return {
      score: 15, level: 'bad', verdict: '疑似广告片', penalty: true,
      advice: '正面识别出推广/营销内容，这张片不会送到对方手里。',
      details: ['🖼 正面识别：广告 / 推广内容'],
    };
  }
  if (!state.frontImg) {
    return {
      score: 0, level: 'bad', verdict: '缺少正面照片', penalty: false,
      advice: '请先上传明信片正面（图案那面）。',
      details: ['🖼 正面：未上传'],
    };
  }
  if (!state.backImg) {
    return {
      score: 20, level: 'bad', verdict: '空片风险', penalty: true,
      advice: '反面没拍，无法确认你写了寄语。请拍下写寄语和地址的那面。',
      details: ['🖼 正面识别：正常明信片', '✍️ 反面：未上传，无法确认寄语'],
    };
  }
  const score = 85 + Math.floor(Math.random() * 11); // 85~95
  return {
    score, level: 'good', verdict: '有诚意的片 ✓', penalty: false,
    advice: '正反面齐全，是一张用心准备的片，可以寄出。',
    details: [
      `🖼 正面识别：${state.frontTheme ? state.frontTheme + '片' : '正常明信片'} ✓`,
      '✍️ 反面识别：手写寄语 ✓ + 收件地址 ✓',
    ],
  };
}

// ---------- 视图切换 ----------
function switchView(view) {
  document.querySelectorAll('.nav-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.view === view));
  document.querySelectorAll('.view').forEach(v => v.hidden = true);
  el('view-' + view).hidden = false;
  renderAll();
}

// ---------- 渲染 ----------
function renderAll() {
  el('quota').textContent = state.quota;
  el('sent-count').textContent = state.sent.length;
  el('received-count').textContent = state.received.length;
  renderCredit();
  renderHome();
  renderSend();
  renderReceive();
  renderPenpalSuggest();
  renderPenpalList();
  renderWall();
}

function renderCredit() {
  const g = creditGrade(state.credit);
  const cap = creditCap(state.credit);
  el('credit-score-val').textContent = state.credit;
  const gradeEl = el('credit-grade');
  gradeEl.textContent = g.name;
  gradeEl.className = 'credit-grade ' + g.cls;
  el('credit-passed').textContent = state.passedCount;
  el('credit-violations').textContent = state.violations;
  el('credit-cap').textContent = cap;
  el('credit-fill').style.width = state.credit + '%';
}

function renderHome() {
  // 待寄出
  const p = el('pending-list');
  if (state.currentMatch) {
    const m = state.currentMatch;
    p.innerHTML = `
      <div class="mini-item">
        <span class="city-chip">${esc(m.recipient.city)}</span>
        <span>${esc(m.recipient.name)} · ${esc(m.id)}</span>
        <span class="muted">待寄出</span>
      </div>`;
  } else {
    p.innerHTML = '<p class="empty">还没有待寄出的片，点上面的按钮开始吧。</p>';
  }
  // 已寄出（含寄送状态）
  el('sent-list').innerHTML = state.sent.map((s, i) => {
    const st = sentStatus(s);
    return `
      <div class="mini-item">
        <span class="city-chip">${esc(s.city)}</span>
        <span>${esc(s.to)} · ${esc(s.id)}${s.resent ? ' · 已补寄' : ''}</span>
        <span class="sent-status ${st.cls}">${st.label}</span>
        ${st.lost ? `<button class="btn-mini" data-resent="${i}">补寄</button>` : ''}
      </div>`;
  }).join('') || '<p class="empty">还没有寄出记录。</p>';

  el('sent-list').querySelectorAll('[data-resent]').forEach(b => {
    b.addEventListener('click', () => {
      const i = Number(b.dataset.resent);
      state.sent[i].sentDay = state.day;
      state.sent[i].resent = true;
      renderAll();
      alert('已补寄一张，重新计时。');
    });
  });
}

function renderSend() {
  const box = el('match-box');
  const form = el('send-form');
  if (!state.currentMatch) {
    box.innerHTML = '<p class="empty">还没有匹配，先回首页「要一个地址」。</p>';
    form.hidden = true;
    return;
  }
  const m = state.currentMatch;
  box.innerHTML = `
    <div class="match-card">
      <span class="id">${esc(m.id)}</span>
      <div class="addr">寄给 <b>${esc(m.recipient.name)}</b> · ${esc(m.recipient.city)}</div>
      <div class="addr">${esc(m.recipient.addr)}</div>
      <div class="intro">TA 的偏好：${esc(m.recipient.intro)}</div>
    </div>`;
  form.hidden = false;
}

function renderReceive() {
  el('recent-received').innerHTML = state.received.slice(-3).reverse().map(r => `
    <div class="mini-item">
      <span class="city-chip">${esc(r.city)}</span>
      <span>${esc(r.from)} · ${esc(r.text)}</span>
    </div>`).join('') || '<p class="empty">还没有收到片。</p>';
}

function renderPenpalSuggest() {
  const box = el('penpal-suggest');
  if (!state.pendingMatch) { box.hidden = true; return; }
  box.hidden = false;
  el('pm-name').textContent = state.pendingMatch.name;
  el('pm-city').textContent = state.pendingMatch.city;
  el('pm-match').textContent = state.pendingMatch.match;
}

function renderPenpalList() {
  el('penpal-count').textContent = state.penpals.length;
  el('penpal-list').innerHTML = state.penpals.map(p => `
    <div class="mini-item">
      <span class="city-chip">${esc(p.city)}</span>
      <span>${esc(p.name)} · 契合度 ${p.match}</span>
      <span class="muted">固定笔友</span>
    </div>`).join('') || '<p class="empty">还没有固定笔友，AI 会在收到合拍的片时推荐。</p>';
}

function renderWall() {
  // 点亮城市
  const lit = new Set(state.received.map(r => r.city));
  el('city-map').innerHTML = CITIES.map(c =>
    `<span class="city-chip ${lit.has(c) ? 'lit' : ''}">${c}</span>`).join('');

  // 明信片墙
  el('wall').innerHTML = state.received.map((r, i) => `
    <div class="postcard" style="background:${grad(r.c)}">
      <span class="stamp">邮</span>
      <div class="pc-top">
        <span class="pc-city">${esc(r.city)}</span>
        <button class="like ${r.liked ? 'on' : ''}" data-i="${i}">${r.liked ? '♥' : '♡'}</button>
      </div>
      <div>
        <div class="pc-text">${esc(r.text)}</div>
        <div class="pc-from">—— ${esc(r.from)} 寄</div>
      </div>
    </div>`).join('') || '<p class="empty">还没有收到片，去「收到」页模拟一张吧。</p>';

  el('wall').querySelectorAll('.like').forEach(b => {
    b.addEventListener('click', () => {
      state.received[Number(b.dataset.i)].liked = !state.received[Number(b.dataset.i)].liked;
      renderWall();
    });
  });
}

// ---------- 主题识别（mock 模拟 AI 看图打标）----------
function startThemeRecognition() {
  const tr = el('theme-result');
  tr.hidden = false;
  tr.innerHTML = '<span class="theme-label">🤖 AI 识别主题中…</span>';
  el('theme-picker').hidden = true;
  setTimeout(() => {
    state.frontTheme = THEMES[Math.floor(Math.random() * THEMES.length)];
    renderTheme();
  }, 700);
}

function renderTheme() {
  const tr = el('theme-result');
  if (!state.frontTheme) { tr.hidden = true; return; }
  tr.hidden = false;
  tr.innerHTML = `
    <span class="theme-label">🤖 AI 识别主题：</span>
    <span class="theme-tag">${esc(state.frontTheme)}</span>
    <button class="theme-edit" id="theme-edit">改</button>`;
  el('theme-edit').addEventListener('click', () => { el('theme-picker').hidden = false; });
}

function renderThemePicker() {
  el('theme-picker').innerHTML = THEMES.map(t =>
    `<span class="theme-chip ${t === state.frontTheme ? 'on' : ''}" data-theme="${t}">${t}</span>`).join('');
  el('theme-picker').querySelectorAll('.theme-chip').forEach(c => {
    c.addEventListener('click', () => {
      state.frontTheme = c.dataset.theme;
      renderTheme();
      renderThemePicker();
      el('theme-picker').hidden = true;
    });
  });
}

// ---------- 图片上传 ----------
function bindUpload(boxId, inputId, previewId, key) {
  const box = el(boxId);
  const input = el(inputId);
  box.addEventListener('click', () => input.click());
  input.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      state[key] = reader.result;
      const img = el(previewId);
      img.src = reader.result;
      img.hidden = false;
      box.querySelector('.upload-placeholder').hidden = true;
      if (key === 'frontImg') startThemeRecognition();
    };
    reader.readAsDataURL(file);
  });
}

function resetSendForm() {
  state.frontImg = null;
  state.backImg = null;
  state.isAd = false;
  state.frontTheme = null;
  el('front-input').value = '';
  el('back-input').value = '';
  el('front-preview').hidden = true;
  el('back-preview').hidden = true;
  el('front-box').querySelector('.upload-placeholder').hidden = false;
  el('back-box').querySelector('.upload-placeholder').hidden = false;
  el('is-ad').checked = false;
  el('theme-result').hidden = true;
  el('theme-picker').hidden = true;
  const rb = el('sincerity-result');
  rb.hidden = true;
  rb.className = 'sincerity';
  rb.innerHTML = '';
  el('btn-confirm-send').disabled = false;
}

// ---------- 交互 ----------
// 要一个地址
el('btn-request').addEventListener('click', () => {
  if (state.quota <= 0) { alert('额度用完了（demo 演示，刷新页面可重置）'); return; }
  const r = RECIPIENTS[state.usedIdx % RECIPIENTS.length];
  state.usedIdx++;
  state.currentMatch = { recipient: r, id: makeId() };
  resetSendForm();
  switchView('send');
});

// 确认寄出：先过照片质检 + 更新信用，通过才放行
el('btn-confirm-send').addEventListener('click', function () {
  if (!state.currentMatch) return;
  const btn = this;
  const resultBox = el('sincerity-result');

  btn.disabled = true;
  resultBox.hidden = false;
  resultBox.className = 'sincerity checking';
  resultBox.innerHTML = '<div class="checking-text">🔍 正在检测这两张照片…</div>';

  setTimeout(() => {
    const r = checkSincerity();

    // 信用变动
    let creditDelta = 0;
    if (r.level === 'good') {
      creditDelta = 2;
      state.credit = Math.min(100, state.credit + creditDelta);
      state.passedCount++;
    } else if (r.penalty) {
      creditDelta = -10;
      state.credit = Math.max(0, state.credit + creditDelta);
      state.violations++;
    }
    renderCredit();

    const creditLine = creditDelta !== 0
      ? `<div class="detail ${creditDelta > 0 ? 'credit-up' : 'credit-down'}">${creditDelta > 0 ? '📈' : '📉'} 信用 ${creditDelta > 0 ? '+' : ''}${creditDelta}</div>`
      : '';

    resultBox.className = 'sincerity ' + r.level;
    resultBox.innerHTML = `
      <div class="sincerity-head">
        <span class="score">${r.score}</span>
        <span class="verdict">${r.verdict}</span>
      </div>
      ${r.details.map(d => `<div class="detail">${d}</div>`).join('')}
      ${creditLine}
      <div class="advice">${r.advice}</div>`;

    if (r.level === 'good') {
      state.sent.push({
        id: state.currentMatch.id,
        to: state.currentMatch.recipient.name,
        city: state.currentMatch.recipient.city,
        text: `已通过质检 · ${state.frontTheme ? state.frontTheme + '片' : '明信片'}`,
        sentDay: state.day,
        etaDays: state.currentMatch.recipient.etaDays,
        resent: false,
      });
      state.quota--;
      state.currentMatch = null;
      switchView('home');
      alert('已寄出！这张片通过了照片质检，信用 +2 ✓');
    } else {
      btn.disabled = false;
    }
  }, 1200);
});

// 模拟时间推进（演示丢件预警）
el('btn-advance-day').addEventListener('click', () => {
  state.day += 3;
  renderAll();
});

// 演示开关：广告片
el('is-ad').addEventListener('change', (e) => { state.isAd = e.target.checked; });

// 输入登记码确认收到（demo：任意非空都算成功）
el('btn-receive-id').addEventListener('click', () => {
  const id = el('receive-id').value.trim();
  if (!id) { alert('请输入片上的登记码'); return; }
  receiveOne();
  el('receive-id').value = '';
  alert('登记成功，已点亮一座城市！');
});

// 模拟收到一张片
el('btn-simulate').addEventListener('click', receiveOne);

function receiveOne() {
  if (state.inboxIdx >= INBOX.length) { alert('演示收件箱空了，刷新页面重新开始。'); return; }
  const card = INBOX[state.inboxIdx++];
  state.received.push({ ...card, liked: false });
  state.quota++; // 收到一张，额度 +1
  state.credit = Math.min(100, state.credit + 1); // 正常收片，信用 +1
  // 片友撮合：契合度 >= 80 触发建议
  if (card.match >= 80) {
    state.pendingMatch = { name: card.from, city: card.city, match: card.match };
  }
  renderAll();
}

// 片友撮合：接受 / 拒绝
el('btn-accept-penpal').addEventListener('click', () => {
  if (state.pendingMatch) {
    state.penpals.push(state.pendingMatch);
    state.pendingMatch = null;
    renderAll();
    alert('已设为固定笔友，以后可以持续给 TA 寄片 ✉️');
  }
});
el('btn-decline-penpal').addEventListener('click', () => {
  state.pendingMatch = null;
  renderAll();
});

// ---------- 图片上传绑定 ----------
bindUpload('front-box', 'front-input', 'front-preview', 'frontImg');
bindUpload('back-box', 'back-input', 'back-preview', 'backImg');

// ---------- 导航 ----------
document.querySelectorAll('.nav-btn').forEach(b =>
  b.addEventListener('click', () => switchView(b.dataset.view)));

// ---------- 启动 ----------
renderThemePicker();
renderAll();
