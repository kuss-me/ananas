(() => {
'use strict';

const tg = window.Telegram && window.Telegram.WebApp;
try {
  if (tg) {
    tg.ready();
    tg.expand();
    if (tg.setHeaderColor) tg.setHeaderColor('#070a13');
    if (tg.setBackgroundColor) tg.setBackgroundColor('#070a13');
    if (tg.disableVerticalSwipes) tg.disableVerticalSwipes();
  }
} catch (e) { /* старые версии клиента */ }

const root = document.getElementById('app');
const fxLayer = document.getElementById('fx');
const toastEl = document.getElementById('toast');

const SUIT = { c: '♣', d: '♦', h: '♥', s: '♠' };
const RANKS = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const rankStr = (r) => (r <= 10 ? String(r) : RANKS[r]);
const cs = (c) => c.r + c.s;
const LINES = ['top', 'middle', 'bottom'];
const CAP = { top: 3, middle: 5, bottom: 5 };
const EMOJIS = ['👍', '😂', '😮', '😡', '🔥', '👏', '😎', '🤝', '🖕', '💩', '🤡', '😈', '💀', '🤬', '😭', '🍀'];
const THEMES = [
  { id: 'green', name: 'Классика' }, { id: 'blue', name: 'Синий' }, { id: 'red', name: 'Бордо' },
  { id: 'purple', name: 'Фиолет' }, { id: 'black', name: 'Графит' }, { id: 'pink', name: 'Розовый' },
  { id: 'gold', name: 'Золото' }, { id: 'teal', name: 'Бирюза' }, { id: 'glass', name: 'Стекло' },
  { id: 'joints', name: 'Косяки' }, { id: 'crackers', name: 'Петарды' },
];
const THEME_KEY = 'ofc_theme';
function loadTheme() {
  try { const t = localStorage.getItem(THEME_KEY); if (THEMES.some((x) => x.id === t)) return t; } catch (e) { /* нет хранилища */ }
  return 'green';
}
const CATN = ['Старшая', 'Пара', '2 пары', 'Сет', 'Стрит', 'Флеш', 'Фулл', 'Каре', 'Стр.-флеш'];

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (n > 0 ? '+' + n : String(n));
const hue = (id) => { let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };

function haptic(kind) {
  try { if (tg && tg.HapticFeedback) tg.HapticFeedback.impactOccurred(kind || 'light'); } catch (e) { /* ignore */ }
}
let toastTimer;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
}
function copyText(text) {
  const done = () => toast('Скопировано');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  } else fallbackCopy(text, done);
}
function fallbackCopy(text, cb) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); cb(); } catch (e) { toast('Не удалось скопировать'); }
  ta.remove();
}

// ---------- DOM-патчер ----------
// Вместо root.innerHTML = ... (полная перестройка страницы на каждый тап) обновляем
// только изменившиеся узлы. Узлы с data-k сопоставляются по ключу и не пересоздаются:
// не мигают, не перезапускают анимации, не перезагружают аватарки.
// data-once: элемент создаётся один раз на ключ и дальше не трогается (полоски таймера).
const keyOf = (n) => (n.nodeType === 1 ? n.getAttribute('data-k') : null);

function morphAttrs(dst, src) {
  const keepDeal = dst.classList.contains('deal');
  for (const a of Array.from(dst.attributes)) {
    if (!src.hasAttribute(a.name)) dst.removeAttribute(a.name);
  }
  for (const a of Array.from(src.attributes)) {
    let v = a.value;
    // не обрываем анимацию раздачи карты, пока она играет
    if (a.name === 'class' && keepDeal && !/\bdeal\b/.test(v)) v += ' deal';
    if (dst.getAttribute(a.name) !== v) dst.setAttribute(a.name, v);
  }
}

function morph(dst, src) {
  if (dst.nodeType !== 1) {
    if (dst.nodeValue !== src.nodeValue) dst.nodeValue = src.nodeValue;
    return;
  }
  if (dst.hasAttribute('data-once') && src.hasAttribute('data-once')) return;
  morphAttrs(dst, src);
  if (dst.tagName === 'INPUT') {
    if (dst !== document.activeElement && dst.value !== src.value) dst.value = src.value;
    return;
  }
  morphKids(dst, src);
}

function morphKids(dst, src) {
  const old = Array.from(dst.childNodes);
  const keyed = new Map();
  for (const n of old) { const k = keyOf(n); if (k) keyed.set(k, n); }
  const used = new Set();
  const out = [];
  let oi = 0;
  for (const s of Array.from(src.childNodes)) {
    const k = keyOf(s);
    let m = null;
    if (k) {
      m = keyed.get(k) || null;
      if (m && used.has(m)) m = null;
    } else {
      let j = oi;
      while (j < old.length && (used.has(old[j]) || keyOf(old[j]))) j++;
      const c = old[j];
      if (c && c.nodeType === s.nodeType && c.nodeName === s.nodeName) { m = c; oi = j + 1; }
    }
    if (m) { used.add(m); morph(m, s); out.push(m); } else out.push(s);
  }
  let at = dst.firstChild;
  for (const n of out) {
    if (n === at) at = at.nextSibling;
    else dst.insertBefore(n, at);
  }
  while (at) { const nx = at.nextSibling; dst.removeChild(at); at = nx; }
}

const tpl = document.createElement('template');
function patch(container, html) {
  tpl.innerHTML = html;
  morphKids(container, tpl.content);
  tpl.innerHTML = '';
}

// не пытаемся повторно грузить аватарки, которые не открылись
const badImg = new Set();
document.addEventListener('error', (e) => {
  const t = e.target;
  if (t && t.tagName === 'IMG') { badImg.add(t.getAttribute('src')); t.remove(); }
}, true);

// ---------- оценка комбинаций (копия серверной логики для подсказок) ----------
function evalHand(cards) {
  const n = cards.length;
  const m = new Map();
  cards.forEach((c) => m.set(c.r, (m.get(c.r) || 0) + 1));
  const g = [...m.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const k = g.map((x) => x[0]);
  const shape = g.map((x) => x[1]).join('');
  if (n === 3) {
    if (shape === '3') return { cat: 3, k };
    if (shape === '21') return { cat: 1, k };
    return { cat: 0, k };
  }
  const flush = cards.every((c) => c.s === cards[0].s);
  let sh = 0;
  if (g.length === 5) {
    if (k[0] - k[4] === 4) sh = k[0];
    else if (k.join() === '14,5,4,3,2') sh = 5;
  }
  if (sh && flush) return { cat: 8, k: [sh] };
  if (shape === '41') return { cat: 7, k };
  if (shape === '32') return { cat: 6, k };
  if (flush) return { cat: 5, k };
  if (sh) return { cat: 4, k: [sh] };
  if (shape === '311') return { cat: 3, k };
  if (shape === '221') return { cat: 2, k };
  if (shape === '2111') return { cat: 1, k };
  return { cat: 0, k };
}
function cmpHands(a, b) {
  if (a.cat !== b.cat) return a.cat - b.cat;
  const len = Math.max(a.k.length, b.k.length);
  for (let i = 0; i < len; i++) {
    const d = (a.k[i] || 0) - (b.k[i] || 0);
    if (d) return d;
  }
  return 0;
}
function lineLabel(cards, cap) {
  if (!cards.length) return '';
  if (cards.length === cap) {
    const v = evalHand(cards);
    if (v.cat === 8 && v.k[0] === 14) return 'Роял';
    return CATN[v.cat];
  }
  const m = new Map();
  cards.forEach((c) => m.set(c.r, (m.get(c.r) || 0) + 1));
  const shape = [...m.values()].sort((a, b) => b - a).join('');
  if (shape[0] === '4') return 'Каре';
  if (shape[0] === '3') return 'Сет';
  if (shape.startsWith('22')) return '2 пары';
  if (shape[0] === '2') return 'Пара';
  return '';
}

// Прогреваем шрифт заголовков эффектов за кадром: иначе первое появление слова может подвиснуть.
(() => {
  const d = document.createElement('div');
  d.className = 'ff-word';
  d.textContent = 'ПРОЁБАНО КРАСАВА АХУЕННО';
  d.style.cssText = 'position:fixed;left:-9999px;top:0;animation:none;font-size:20px';
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 4000);
})();

// ---------- состояние ----------
let socket = null;
let cfg = { botUsername: '', appShortName: '' };
let me = null;
let st = null;
let offset = 0;
let joinCode = '';
const ui = { modal: null, emoji: false, selected: null, busy: false, online: false, codeInput: '', theme: loadTheme() };
const form = { maxPlayers: 2, bots: 0, fantasyland: true, turnTimerSec: 60, series: true, scoring: 'standard', pointValue: 1 };
let pend = { sig: '', place: [] };
const seen = new Set();
let fresh = [];
let lastHandNo = -1;
let drag = null;
let pendingRender = false;
let suppressClickUntil = 0;
let VW = window.innerWidth;
let VH = window.innerHeight;

const qs = new URLSearchParams(location.search);
const initData = (tg && tg.initData) || '';
const devId = qs.get('dev');
const startParam = (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param) || qs.get('room') || '';
if (/^\d{4}$/.test(startParam)) joinCode = startParam;

const myPlayer = () => (st && me ? st.players.find((p) => p.id === me.id) : null);
const need = () => (st.you.mode === 'fl' ? 13 : st.you.mode === 'first' ? 5 : 2);
const canAct = () => !!(st && st.phase === 'playing' && st.you && st.you.hand.length > 0 && !ui.busy);
const nowSrv = () => Date.now() + offset;
const secs = (dl) => Math.ceil(Math.max(0, dl - nowSrv()) / 1000) + ' с';

function inviteLink(code) {
  if (cfg.botUsername && cfg.appShortName) return `https://t.me/${cfg.botUsername}/${cfg.appShortName}?startapp=${code}`;
  if (cfg.botUsername) return `https://t.me/${cfg.botUsername}?start=${code}`;
  return `${location.origin}/?room=${code}`;
}
function shareInvite() {
  const link = inviteLink(st.code);
  const text = `Играем в китайский покер! Комната ${st.code}`;
  const url = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;
  if (tg && tg.openTelegramLink) tg.openTelegramLink(url);
  else window.open(url, '_blank');
}

// ---------- построение HTML ----------
function cardHtml(c, key, extra, attrs, delay) {
  let cls = 'card' + (c.s === 'h' || c.s === 'd' ? ' red' : '') + (extra ? ' ' + extra : '');
  let style = '';
  let k = '';
  if (key) {
    k = ` data-k="${key}"`;
    if (!seen.has(key)) {
      fresh.push(key);
      // карту, которую вы сами только что положили, не «раздаём» заново
      if (!(extra && extra.indexOf('pend') >= 0)) {
        cls += ' deal';
        if (delay) style = ` style="--d:${delay}s"`;
      }
    }
  }
  return `<div class="${cls}"${k}${style} ${attrs || ''}><span class="r">${rankStr(c.r)}</span><span class="s">${SUIT[c.s]}</span></div>`;
}

function avatar(p, big, small) {
  const ini = p.bot ? '🤖' : esc(([...String(p.name)][0] || '?').toUpperCase());
  const img = p.photo && !badImg.has(p.photo)
    ? `<img src="${esc(p.photo)}" alt="" decoding="async" referrerpolicy="no-referrer">` : '';
  return `<span class="ava${big ? ' lg' : small ? ' sm' : ''}" style="--h:${hue(p.id)}">${ini}${img}</span>`;
}

function boardHtml(p, isMe) {
  const b = p.board;
  if (!b) {
    return LINES.map((l) => `<div class="lrow"><div class="line">${'<div class="card back"></div>'.repeat(CAP[l])}</div></div>`).join('');
  }
  return LINES.map((l) => {
    const cards = b[l];
    let html = cards.map((c, idx) => cardHtml(c, `${st.handNo}|${p.id}|${l}|${idx}|${cs(c)}`)).join('');
    const pc = isMe && st.phase === 'playing' && st.you ? pend.place.filter((x) => x.line === l) : [];
    pc.forEach((x, j) => {
      const c = st.you.hand[x.i];
      html += cardHtml(c, `${st.handNo}|${p.id}|${l}|${cards.length + j}|${cs(c)}`, 'pend', `data-pend="${x.i}"`);
    });
    for (let s = cards.length + pc.length; s < CAP[l]; s++) html += '<div class="slot"></div>';
    const all = cards.concat(pc.map((x) => st.you.hand[x.i]));
    const lbl = isMe ? lineLabel(all, CAP[l]) : '';
    const armed = isMe && ui.selected !== null && cards.length + pc.length < CAP[l] ? ' armed' : '';
    const attr = isMe ? ` data-line="${l}"` : '';
    return `<div class="lrow"><div class="line${armed}"${attr}>${html}</div>${lbl ? `<span class="lbl">${lbl}</span>` : ''}</div>`;
  }).join('');
}

function timerTotal(p) {
  const base = st.settings.turnTimerSec * 1000;
  const t = p.fl && base ? Math.max(60000, base * 2) : base;
  const rem = Math.max(0, p.deadline - nowSrv());
  return Math.max(t, rem, 1000);
}

// Полоска таймера: одна CSS-анимация, JS её не трогает. Ключ = дедлайн, поэтому
// на новый ход создаётся новый элемент, а повторные перерисовки его не задевают.
function tbarHtml(deadline, total) {
  const rem = Math.max(0, deadline - nowSrv());
  const t = Math.max(total, rem, 1000);
  return `<div class="tbar" data-k="tb${deadline}" data-once><i style="animation-duration:${t}ms;animation-delay:-${Math.round(t - rem)}ms"></i></div>`;
}

function discHtml(p, isMe) {
  if (p.discards && p.discards.length) {
    const cards = p.discards.map((c) =>
      `<b class="mc f${c.s === 'h' || c.s === 'd' ? ' red' : ''}"><span>${rankStr(c.r)}</span><span>${SUIT[c.s]}</span></b>`).join('');
    return `<span class="dcs">${isMe ? '<i>Сброс</i>' : ''}${cards}</span>`;
  }
  if (p.discardN > 0) return `<span class="dcs">${'<b class="mc"></b>'.repeat(p.discardN)}</span>`;
  return '';
}

function seatHtml(p, isMe) {
  const playing = st.phase === 'playing';
  const turn = playing && p.toAct;
  const pv = st.settings.pointValue;
  const bal = p.total * pv;
  const dealer = st.buttonId === p.id ? '<span class="dbtn">D</span>' : '';
  const fl = playing && p.fl && p.inHand ? '<span class="flb">FL</span>' : '';
  const res = st.phase === 'showdown' && st.result ? st.result.players.find((x) => x.id === p.id) : null;
  const foul = res && res.foul ? '<span class="flb bad">ФОЛ</span>' : '';
  const bar = !isMe && turn && p.deadline > 0 ? tbarHtml(p.deadline, timerTotal(p)) : '';
  const body = p.inHand || st.phase === 'showdown'
    ? `<div class="board">${boardHtml(p, isMe)}</div>`
    : '<div class="wait">ждёт следующую раздачу</div>';
  return `<div class="seat ${isMe ? 'me' : 'opp'}${turn ? ' turn' : ''}${p.connected ? '' : ' off'}" data-k="s-${esc(p.id)}" data-pid="${esc(p.id)}">
    <div class="sinfo"><div class="shead">${avatar(p, false, true)}<span class="sname">${esc(p.name)}${isMe ? ' (вы)' : ''}</span></div>
    <div class="smeta"><span class="sbal ${bal > 0 ? 'pos' : bal < 0 ? 'neg' : ''}">${fmt(bal)}${pv > 1 ? ' 🪙' : ''}</span>${dealer}${fl}${foul}</div>${discHtml(p, isMe)}</div>
    ${bar}${body}</div>`;
}

function headerHtml(stat) {
  return `<div class="top">
    <button class="chip glass" data-act="leave-ask">‹ Выйти</button>
    <button class="chip glass code-chip" data-act="share">#${st.code} ⤴</button>
    <div class="grow stat">${stat || ''}</div>
    <button class="chip glass" data-act="emoji-toggle">😊</button>
    <button class="chip glass" data-act="themes">🎨</button>
    <button class="chip glass" data-act="rules">?</button></div>`;
}

function settingsTags(s) {
  return [
    `👥 до ${s.maxPlayers}`,
    s.bots ? `🤖 Боты: ${s.bots}` : '',
    s.turnTimerSec ? `⏱ ${s.turnTimerSec} с` : '⏱ без таймера',
    s.scoring === 'standard' ? 'Стандарт 1-6 + роялти' : 'Без роялти',
    s.series ? 'Серия партий' : 'Одна партия',
    s.fantasyland && s.series ? 'Fantasyland' : 'Без Fantasyland',
    `🪙 ${s.pointValue} за очко`,
  ].filter(Boolean).map((t) => `<span class="tag">${t}</span>`).join('');
}

function homeScreen() {
  return `<div class="view" data-k="v-home"><div class="screen">
    <div class="hero"><div class="logo">♠</div><h1>Китайский покер</h1><p>Pineapple OFC · играйте с друзьями в Telegram</p></div>
    <div class="glass pad row">${avatar(me, true)}<div class="grow"><b>${esc(me.name)}</b><div class="hint">Вы в игре</div></div></div>
    <button class="btn primary big" data-act="bot-open">🤖 Играть с ботом</button>
    <button class="btn big" data-act="create-open">Создать комнату</button>
    <div class="glass join"><input id="code" inputmode="numeric" maxlength="4" placeholder="Код комнаты" value="${esc(ui.codeInput)}">
      <button class="btn" data-act="join">Войти</button></div>
    <button class="btn ghost" data-act="rules">Правила и подсказки</button></div></div>`;
}

function waitScreen() {
  const s = st.settings;
  const isHost = st.hostId === me.id;
  let rows = '';
  for (let i = 0; i < s.maxPlayers; i++) {
    const p = st.players[i];
    rows += p
      ? `<div class="prow">${avatar(p)}<span class="pname">${esc(p.name)}${p.id === me.id ? ' (вы)' : ''}</span>${p.id === st.hostId ? '<span>👑</span>' : ''}<span class="dot-st${p.connected ? ' on' : ''}"></span></div>`
      : '<div class="prow empty">Свободное место</div>';
  }
  const n = st.players.length;
  return `<div class="view" data-k="v-wait">${headerHtml('')}<div class="screen">
    <div class="glass pad"><div class="hint" style="text-align:center">Код комнаты</div><div class="code">${st.code}</div>
      <div class="actions" style="margin-top:8px"><button class="btn primary" data-act="share">Пригласить</button>
      <button class="btn" data-act="copy-link">Скопировать ссылку</button></div></div>
    <div class="glass pad"><div class="tags">${settingsTags(s)}</div>
      ${s.fantasyland && !s.series ? '<div class="hint" style="margin-top:8px">Fantasyland работает только в режиме серии.</div>' : ''}</div>
    <div style="display:flex;flex-direction:column;gap:8px">${rows}</div>
    ${isHost
      ? `<button class="btn primary big" data-act="start" ${n < 2 ? 'disabled' : ''}>Начать игру (${n})</button>
         <div class="hint" style="text-align:center">${n < 2 ? 'Нужно минимум 2 игрока.' : 'Можно начинать, даже если не все места заняты.'}</div>`
      : '<div class="hint" style="text-align:center">Ждём, пока хозяин начнёт игру…</div>'}</div></div>`;
}

function emojiPanel() {
  return `<div class="emojis" data-k="emojis">${EMOJIS.map((e) => `<button data-act="emoji" data-e="${e}">${e}</button>`).join('')}</div>`;
}

// ---------- геометрия руки и дока ----------
// Рука в один ряд (до 6 карт) или в два ряда (Fantasyland, 14-17 карт).
function handGeom(n) {
  const many = n > 6;
  const cols = many ? Math.ceil(n / 2) : 5;
  const gap = many ? 4 : 8;
  const byW = Math.floor((VW - 40 - (cols - 1) * gap) / cols);
  const byH = many ? Math.floor(VH * 0.056) : Math.min(48, Math.floor(VH * 0.07));
  const cw = Math.max(26, Math.min(byW, byH, 52));
  const rows = many ? 2 : 1;
  return {
    cw, gap,
    width: cols * cw + (cols - 1) * gap,
    height: Math.round(rows * cw * 1.4 + (rows - 1) * gap),
  };
}
// Высота дока одинакова в течение всей раздачи, поэтому стол не меняет размер между ходами.
function dockMin() {
  const meP = myPlayer();
  const n = meP && meP.fl ? (st.you && st.you.flCards) || 14 : 5;
  return 98 + handGeom(n).height;
}

function actDock() {
  const y = st.you;
  const hand = y.hand;
  const n = need();
  const placed = pend.place.length;
  const used = new Set(pend.place.map((x) => x.i));
  const meP = myPlayer();
  const g = handGeom(hand.length);
  const title = y.mode === 'first' ? `Расставьте 5 карт (${placed}/5)`
    : y.mode === 'street' ? `Выложите 2 карты, третья в сброс (${placed}/2)`
    : `Fantasyland: 13 из ${hand.length} (${placed}/13)`;
  const handHtml = hand.map((c, i) => {
    if (used.has(i)) return '<div class="slot"></div>';
    const disc = placed === n;
    const sel = ui.selected === i;
    return cardHtml(c, `h|${pend.sig}|${i}`, `hcard${sel ? ' sel' : ''}${disc ? ' disc' : ''}`, `data-hand="${i}"`, i * 0.06);
  }).join('');

  let warn = '';
  if (placed === n && meP && meP.board) {
    const b = {};
    LINES.forEach((l) => { b[l] = meP.board[l].concat(pend.place.filter((x) => x.line === l).map((x) => hand[x.i])); });
    if (b.top.length === 3 && b.middle.length === 5 && b.bottom.length === 5) {
      const t = evalHand(b.top), m = evalHand(b.middle), d = evalHand(b.bottom);
      if (cmpHands(m, t) < 0 || cmpHands(d, m) < 0) warn = '⚠ Фол: низ ≥ середина ≥ верх';
    }
  }
  const dl = meP && meP.deadline > 0 ? meP.deadline : 0;
  return `<div class="tline"><span${warn ? ' class="warn"' : ''}>${warn || title}</span>${dl ? `<span data-deadline="${dl}">${secs(dl)}</span>` : ''}</div>
    ${dl ? tbarHtml(dl, timerTotal(meP)) : ''}
    <div class="hand" style="--cw:${g.cw}px;--g:${g.gap}px;width:${g.width}px">${handHtml}</div>
    <div class="actions"><button class="btn" data-act="reset" ${placed ? '' : 'disabled'}>Сбросить</button>
    <button class="btn primary" data-act="submit" ${placed === n && !ui.busy ? '' : 'disabled'}>Готово</button></div>`;
}

function resultDock() {
  const r = st.result;
  const pv = st.settings.pointValue;
  const isHost = st.hostId === me.id;
  if (!r) return '<div class="idle">Вскрытие</div>';
  const dot = (v, n) => `<span class="d ${v > 0 ? 'w' : v < 0 ? 'l' : 't'}">${n}</span>`;
  const rows = r.players.map((p) => {
    let vs = '';
    let scoopB = '';
    if (p.id !== me.id) {
      const x = r.pairs.find((q) => (q.a === me.id && q.b === p.id) || (q.b === me.id && q.a === p.id));
      if (x) {
        const s = x.a === me.id ? 1 : -1;
        const L = x.r.lines.map((v) => v * s);
        const scoop = x.r.scoop * s;
        vs = `<span class="vs" title="верх / середина / низ против вас">${dot(L[0], 'В')}${dot(L[1], 'С')}${dot(L[2], 'Н')}</span>`;
        scoopB = scoop > 0 ? '<span class="badge gold">вы скупили</span>' : scoop < 0 ? '<span class="badge bad">вас скупили</span>' : '';
      }
    }
    const badges = [
      p.foul ? '<span class="badge bad">ФОЛ</span>' : '',
      p.royalties > 0 ? `<span class="badge">роялти +${p.royalties}</span>` : '',
      p.nextFl > 0 ? `<span class="badge gold">FL ↻ ${p.nextFl}</span>` : '',
      scoopB,
    ].join('');
    return `<div class="res" data-k="r-${esc(p.id)}">${avatar({ id: p.id, name: p.name, bot: !!(st.players.find((q) => q.id === p.id) || {}).bot }, false, true)}
      <div class="nm"><b>${esc(p.name)}${p.id === me.id ? ' (вы)' : ''}</b>${badges}</div>${vs}
      <div class="delta ${p.delta > 0 ? 'pos' : p.delta < 0 ? 'neg' : ''}">${fmt(p.delta)}${pv > 1 ? `<small>${fmt(p.delta * pv)} 🪙</small>` : ''}</div></div>`;
  }).join('');
  let foot = '';
  if (st.nextHandAt > 0) foot += `<div class="hint" style="text-align:center" data-next="${st.nextHandAt}">${nextText(st.nextHandAt)}</div>`;
  const canStart = st.players.length >= 2;
  if (isHost) foot += `<button class="btn primary" style="height:40px;padding:0" data-act="start" ${canStart ? '' : 'disabled'}>${st.settings.series ? 'Раздать сейчас' : 'Новая раздача'}</button>`;
  else if (!st.settings.series) foot += '<div class="hint" style="text-align:center">Ждём, пока хозяин начнёт новую раздачу…</div>';
  if (!canStart) foot += '<div class="hint" style="text-align:center">Ждём соперников…</div>';
  return `<div class="dock-title">Раздача №${r.hand}</div>${rows}${foot}`;
}

const nextText = (t) => `Следующая раздача через ${Math.max(0, Math.ceil((t - nowSrv()) / 1000))} с`;

function dockHtml() {
  let inner;
  if (st.phase === 'showdown') inner = resultDock();
  else {
    const meP = myPlayer();
    if (!meP || !meP.inHand) inner = '<div class="idle">Вы сядете за стол в следующей раздаче</div>';
    else if (st.you && st.you.hand.length) inner = actDock();
    else {
      const t = st.players.find((p) => p.id === st.turnId);
      const text = meP.done ? 'Карты расставлены. Ждём остальных…' : t ? `Ходит ${esc(t.name)}…` : 'Ждём ходов соперников…';
      const dl = t && t.deadline > 0 ? t.deadline : 0;
      inner = `<div class="idle">${text}${dl ? ` · <span data-deadline="${dl}">${secs(dl)}</span>` : ''}</div>${dl ? tbarHtml(dl, timerTotal(t)) : ''}`;
    }
  }
  return `<div class="dock glass" data-k="dock" style="min-height:${dockMin()}px">${ui.emoji ? emojiPanel() : ''}${inner}</div>`;
}

function tableScreen() {
  const opps = st.players.filter((p) => p.id !== me.id);
  const meP = myPlayer();
  const stat = st.phase === 'showdown' ? 'Вскрытие'
    : `Раздача №${st.handNo} · ${st.street <= 4 ? `улица ${st.street + 1}/5` : 'Fantasyland'}`;
  const oppsHtml = opps.length
    ? `<div class="opps n${Math.min(opps.length, 3)}" data-k="opps" style="--n:${opps.length}">${opps.map((p) => seatHtml(p, false)).join('')}</div>`
    : '<div class="opps n0" data-k="opps">Ждём соперников…</div>';
  return `<div class="view" data-k="v-table">${headerHtml(stat)}<div class="table-wrap"><div class="table"><div class="felt">
    ${oppsHtml}${meP ? seatHtml(meP, true) : ''}
    </div></div></div>${dockHtml()}</div>`;
}

function segHtml(key, type, opts, cur, disabled, min) {
  return `<div class="seg">${opts.map((o) =>
    `<button data-act="f" data-k="${key}" data-t="${type}" data-v="${o[0]}" class="${String(cur) === String(o[0]) ? 'on' : ''}" ${disabled || (min !== undefined && Number(o[0]) < min) ? 'disabled' : ''}>${o[1]}</button>`).join('')}</div>`;
}

function modalHtml() {
  if (ui.modal === 'create') {
    return `<div class="overlay" data-k="m-create" data-act="close"><div class="modal glass" data-stop="1">
      <h2>Новая комната</h2>
      <h4>Боты</h4>${segHtml('bots', 'n', [[0, 'Нет'], [1, '1 бот'], [2, '2 бота']], form.bots)}
      <div class="hint" style="margin-top:6px">${form.bots === 0 ? 'Играйте с друзьями или добавьте бота для тренировки.' : form.maxPlayers === form.bots + 1 ? 'Только вы и боты: игра начнётся сразу.' : 'Боты займут места, остальные места займут друзья.'}</div>
      <h4>Игроков за столом</h4>${segHtml('maxPlayers', 'n', [[2, '2'], [3, '3'], [4, '4']], form.maxPlayers, false, form.bots + 1)}
      <div class="hint" style="margin-top:6px">${form.bots ? 'Боты тоже занимают место за столом.' : 'Начать можно и в неполном составе, от 2 игроков.'}</div>
      <h4>Таймер на ход</h4>${segHtml('turnTimerSec', 'n', [[30, '30 с'], [60, '60 с'], [90, '90 с'], [0, 'Без']], form.turnTimerSec)}
      <h4>Подсчёт очков</h4>${segHtml('scoring', 's', [['standard', 'Стандарт 1-6'], ['simple', 'Без роялти']], form.scoring)}
      <h4>Формат</h4>${segHtml('series', 'b', [[true, 'Серия партий'], [false, 'Одна партия']], form.series)}
      <h4>Fantasyland</h4>${segHtml('fantasyland', 'b', [[true, 'Включить'], [false, 'Выключить']], form.fantasyland && form.series, !form.series)}
      ${!form.series ? '<div class="hint" style="margin-top:6px">В режиме одной партии Fantasyland недоступен.</div>' : ''}
      <h4>Цена очка (виртуальные фишки)</h4>${segHtml('pointValue', 'n', [[1, '1'], [5, '5'], [10, '10'], [50, '50'], [100, '100']], form.pointValue)}
      <div class="actions" style="margin-top:18px"><button class="btn" data-act="close">Отмена</button><button class="btn primary" data-act="create">Создать</button></div>
    </div></div>`;
  }
  if (ui.modal === 'rules') {
    return `<div class="overlay" data-k="m-rules" data-act="close"><div class="modal glass rules" data-stop="1">
      <h2>Правила Pineapple OFC</h2>
      <ul>
        <li>Каждый выкладывает 13 карт в три ряда: верх (3), середина (5), низ (5). Карты всех видны.</li>
        <li>Первая улица: 5 карт. Затем 4 раза по 3 карты: две кладёте в ряды, одна уходит в сброс.</li>
        <li>Ряды должны усиливаться: низ не слабее середины, середина не слабее верха. Иначе фол: вы проигрываете все линии и скуп, соперник сохраняет роялти.</li>
        <li>Очки против каждого соперника: +1 за выигранную линию, +3 за все три (скуп), плюс разница роялти.</li>
        <li>Роялти, верх: пара 66 = 1 … AA = 9, сет 222 = 10 … AAA = 22.</li>
        <li>Роялти, середина: сет 2, стрит 4, флеш 8, фулл 12, каре 20, стрит-флеш 30, роял 50.</li>
        <li>Роялти, низ: стрит 2, флеш 4, фулл 6, каре 10, стрит-флеш 15, роял 25.</li>
        <li>Fantasyland: пара QQ+ сверху без фола даёт 14–16 карт в следующей раздаче, сет сверху даёт 17. Удержать: сет сверху, фулл и выше в середине или каре и выше внизу.</li>
      </ul>
      <h4>Управление</h4>
      <p>Перетащите карту на нужный ряд или коснитесь карты, а затем ряда. Золотая рамка означает карту, которую можно вернуть касанием. Свои сброшенные карты видны рядом с вашим именем, у соперников видно только их количество. Когда всё расставлено, нажмите «Готово». При истечении таймера ход делается автоматически.</p>
      <div class="actions" style="margin-top:14px"><button class="btn primary" data-act="close">Понятно</button></div>
    </div></div>`;
  }
  if (ui.modal === 'themes') {
    return `<div class="overlay light" data-k="m-themes" data-act="close"><div class="modal glass" data-stop="1">
      <h2>Тема стола</h2>
      <div class="themes">${THEMES.map((t) => `<button class="th${t.id === ui.theme ? ' on' : ''}" data-act="theme" data-id="${t.id}"><span class="pv theme-${t.id}"></span>${t.name}</button>`).join('')}</div>
      <div class="hint" style="margin-top:10px">Тема меняет только ваш вид стола, у соперников свой.</div>
      <div class="actions" style="margin-top:14px"><button class="btn primary" data-act="close">Готово</button></div>
    </div></div>`;
  }
  if (ui.modal === 'leave') {
    return `<div class="overlay" data-k="m-leave" data-act="close"><div class="modal glass" data-stop="1">
      <h2>Выйти из комнаты?</h2>
      <p class="mut">Если раздача идёт, ваши карты доиграются автоматически.</p>
      <div class="actions"><button class="btn" data-act="close">Остаться</button><button class="btn danger" data-act="leave">Выйти</button></div>
    </div></div>`;
  }
  return '';
}

// ---------- размер карт: всё помещается на экран без прокрутки ----------
function applySizes(cwO, cwM) {
  root.style.setProperty('--cwo', cwO + 'px');
  root.style.setProperty('--cwm', cwM + 'px');
}
function fit() {
  const w = root.querySelector('.table-wrap');
  const felt = w && w.querySelector('.felt');
  if (!felt || !st) return;
  const W = w.clientWidth;
  const H = w.clientHeight;
  if (W < 50 || H < 50) return;
  const nOpp = Math.min(3, Math.max(1, st.players.length - 1));
  const Wf = W - 34;                       // поля стола и сукна
  const over = 32 + (nOpp === 1 ? 44 : 64) + 36 + 8 + 6; // всё, кроме самих карт (шапки мест, отступы)
  const units = Math.max(8, (H - over) / 4.8);           // доска = 4.8 ширины карты по высоте
  const capO = ((Wf - (nOpp - 1) * 4) / nOpp - 6) / 5.52; // доска = 5.52 ширины карты по ширине
  const capM = (Wf - 84) / 5.52;                          // запас под подписи комбинаций
  let cwM = Math.min(capM, units - Math.min(capO, units * 0.45));
  let cwO = Math.min(capO, units - cwM);
  cwM = Math.floor(Math.max(14, cwM));
  cwO = Math.floor(Math.max(12, cwO));
  applySizes(cwO, cwM);
  // страховка: если что-то всё же не поместилось, чуть уменьшаем карты
  for (let i = 0; i < 10 && felt.scrollHeight > felt.clientHeight + 1 && cwM > 16; i++) {
    cwM -= 2;
    cwO = Math.max(12, cwO - 1);
    applySizes(cwO, cwM);
  }
}

// ---------- отрисовка ----------
let dirty = false;
function render() {
  if (dirty) return;
  dirty = true;
  requestAnimationFrame(doRender);
}

function doRender() {
  dirty = false;
  if (drag && drag.moved) { pendingRender = true; return; }
  pendingRender = false;
  fresh = [];
  const themeCls = 'theme-' + ui.theme;
  if (root.className !== themeCls) root.className = themeCls;
  if (st && st.handNo !== lastHandNo) { lastHandNo = st.handNo; seen.clear(); }

  let html;
  let onTable = false;
  if (!initData && !devId) {
    html = `<div class="view" data-k="v-open"><div class="screen" style="justify-content:center;text-align:center"><div class="hero"><div class="logo">♠</div><h1>Откройте игру в Telegram</h1>
      <p>Найдите бота и нажмите «Играть» или откройте ссылку-приглашение.</p></div></div></div>`;
  } else if (!me) {
    html = '<div class="view" data-k="v-boot"><div class="screen" style="justify-content:center;text-align:center"><div class="hero"><div class="logo">♠</div><p>Подключение…</p></div></div></div>';
  } else if (!st) html = homeScreen();
  else if (st.phase === 'lobby') html = waitScreen();
  else { html = tableScreen(); onTable = true; }

  const banner = ui.online ? '' : '<div class="banner" data-k="banner">Нет соединения. Переподключаемся…</div>';
  patch(root, banner + html + modalHtml());
  fresh.forEach((k) => seen.add(k));
  if (seen.size > 4000) seen.clear();

  if (onTable) fit();
  collectLive();
  tick();
}

// Живые счётчики секунд: обновляем только их текст раз в секунду.
let live = [];
function collectLive() { live = Array.from(root.querySelectorAll('[data-deadline],[data-next]')); }
function tick() {
  if (!live.length || document.hidden) return;
  for (const el of live) {
    const txt = el.dataset.deadline ? secs(+el.dataset.deadline) : nextText(+el.dataset.next);
    if (el.textContent !== txt) el.textContent = txt;
  }
}
setInterval(tick, 1000);

window.addEventListener('resize', () => { VW = window.innerWidth; VH = window.innerHeight; render(); });
if (window.ResizeObserver) new ResizeObserver(() => { if (VW !== window.innerWidth || VH !== window.innerHeight) { VW = window.innerWidth; VH = window.innerHeight; } render(); }).observe(root);
if (tg && tg.onEvent) tg.onEvent('viewportChanged', () => render());
document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); tick(); } });

// ---------- действия ----------
function placeCard(i, line) {
  if (!canAct()) return;
  if (pend.place.some((x) => x.i === i)) return;
  if (pend.place.length >= need()) { toast('Уже расставлено, нажмите «Готово»'); return; }
  const have = st.you && myPlayer().board[line].length + pend.place.filter((x) => x.line === line).length;
  if (have >= CAP[line]) { toast('Эта линия заполнена'); return; }
  pend.place.push({ i, line });
  ui.selected = null;
  haptic('light');
  render();
}

function submit() {
  if (!canAct() || pend.place.length !== need()) return;
  const y = st.you;
  let payload;
  if (y.mode === 'fl') {
    payload = { top: [], middle: [], bottom: [] };
    pend.place.forEach((x) => payload[x.line].push(x.i));
  } else {
    const used = new Set(pend.place.map((x) => x.i));
    payload = { place: pend.place.map((x) => ({ i: x.i, line: x.line })) };
    if (y.mode === 'street') payload.discard = y.hand.findIndex((_, i) => !used.has(i));
  }
  ui.busy = true;
  haptic('medium');
  render();
  socket.emit('game:place', payload, (res) => {
    ui.busy = false;
    if (!res || !res.ok) toast((res && res.error) || 'Ошибка хода');
    render();
  });
}

function act(name, el) {
  switch (name) {
    case 'create-open': form.bots = 0; ui.modal = 'create'; render(); break;
    case 'bot-open': form.bots = 1; form.maxPlayers = Math.max(form.maxPlayers, 2); ui.modal = 'create'; render(); break;
    case 'rules': ui.modal = 'rules'; render(); break;
    case 'leave-ask': ui.modal = 'leave'; render(); break;
    case 'close': ui.modal = null; render(); break;
    case 'f': {
      const t = el.dataset.t;
      const v = el.dataset.v;
      form[el.dataset.k] = t === 'n' ? Number(v) : t === 'b' ? v === 'true' : v;
      if (el.dataset.k === 'series' && !form.series) form.fantasyland = false;
      if (el.dataset.k === 'bots' && form.maxPlayers < form.bots + 1) form.maxPlayers = form.bots + 1;
      render();
      break;
    }
    case 'create':
      socket.emit('room:create', { ...form, fantasyland: form.fantasyland && form.series }, (res) => {
        if (res && res.ok) { ui.modal = null; render(); } else toast((res && res.error) || 'Не удалось создать комнату');
      });
      break;
    case 'join': {
      const code = ui.codeInput.trim();
      if (!/^\d{4}$/.test(code)) { toast('Введите 4 цифры кода'); break; }
      socket.emit('room:join', { code }, (res) => { if (!res || !res.ok) toast((res && res.error) || 'Не удалось войти'); });
      break;
    }
    case 'leave':
      ui.modal = null;
      socket.emit('room:leave', {}, () => { st = null; pend = { sig: '', place: [] }; render(); });
      break;
    case 'share': shareInvite(); break;
    case 'copy-link': copyText(inviteLink(st.code)); break;
    case 'start':
      socket.emit('room:start', {}, (res) => { if (!res || !res.ok) toast((res && res.error) || 'Не удалось начать'); });
      break;
    case 'themes': ui.modal = 'themes'; render(); break;
    case 'theme':
      ui.theme = el.dataset.id;
      try { localStorage.setItem(THEME_KEY, ui.theme); } catch (e) { /* ignore */ }
      render();
      break;
    case 'emoji-toggle': ui.emoji = !ui.emoji; render(); break;
    case 'emoji':
      socket.emit('chat:emoji', { e: el.dataset.e });
      ui.emoji = false;
      render();
      break;
    case 'reset': pend.place = []; ui.selected = null; render(); break;
    case 'submit': submit(); break;
    default: break;
  }
}

document.addEventListener('click', (e) => {
  if (Date.now() < suppressClickUntil) return;
  const pc = e.target.closest('[data-pend]');
  if (pc && canAct()) {
    const i = Number(pc.dataset.pend);
    pend.place = pend.place.filter((x) => x.i !== i);
    haptic('light');
    render();
    return;
  }
  const a = e.target.closest('[data-act]');
  if (a) {
    if (a.classList.contains('overlay') && e.target !== a) return;
    act(a.dataset.act, a);
    return;
  }
  const ln = e.target.closest('[data-line]');
  if (ln && ui.selected !== null && canAct()) placeCard(ui.selected, ln.dataset.line);
});

document.addEventListener('input', (e) => {
  if (e.target && e.target.id === 'code') {
    e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4);
    ui.codeInput = e.target.value;
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target && e.target.id === 'code') act('join');
});

// ---------- перетаскивание карт ----------
// Призрак двигается через transform (без перерасчёта вёрстки), зоны линий измеряются один раз
// в начале жеста, обновление не чаще одного раза за кадр.
function lineAt(x, y) {
  let best = null;
  let bd = 1e9;
  for (const o of drag.rects) {
    const r = o.r;
    const m = 8;
    if (x < r.left - m || x > r.right + m || y < r.top - m || y > r.bottom + m) continue;
    const d = Math.abs(y - (r.top + r.bottom) / 2);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

function startDrag() {
  drag.moved = true;
  const g = drag.el.cloneNode(true);
  g.id = 'ghost';
  g.removeAttribute('data-k');
  g.removeAttribute('data-hand');
  g.classList.remove('sel', 'deal', 'hcard', 'lifted', 'disc');
  g.style.setProperty('--cw', drag.el.offsetWidth + 'px');
  document.body.appendChild(g);
  drag.ghost = g;
  drag.el.classList.add('lifted');
  drag.rects = Array.from(document.querySelectorAll('[data-line]')).map((el) => ({ el, line: el.dataset.line, r: el.getBoundingClientRect() }));
  haptic('light');
}

function dragFrame() {
  if (!drag) return;
  drag.raf = 0;
  drag.ghost.style.transform = `translate3d(${drag.px}px,${drag.py}px,0) translate(-50%,-50%) rotate(6deg) scale(1.15)`;
  const hit = lineAt(drag.px, drag.py);
  const el = hit ? hit.el : null;
  if (el !== drag.over) {
    if (drag.over) drag.over.classList.remove('over');
    if (el) el.classList.add('over');
    drag.over = el;
  }
  drag.line = hit ? hit.line : null;
}

function endDrag(d) {
  if (d.raf) cancelAnimationFrame(d.raf);
  if (d.ghost) d.ghost.remove();
  if (d.over) d.over.classList.remove('over');
}

document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const c = e.target.closest('[data-hand]');
  if (!c || !canAct() || pend.place.length >= need()) return;
  drag = { i: Number(c.dataset.hand), x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY - 40, moved: false, el: c, ghost: null, line: null, over: null, rects: null, raf: 0 };
});
window.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.moved) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
    startDrag();
  }
  drag.px = e.clientX;
  drag.py = e.clientY - 40;
  if (!drag.raf) drag.raf = requestAnimationFrame(dragFrame);
});
window.addEventListener('pointerup', () => {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.moved) {
    suppressClickUntil = Date.now() + 80;
    endDrag(d);
    if (d.line) placeCard(d.i, d.line);
    else doRender();
  } else {
    ui.selected = ui.selected === d.i ? null : d.i;
    haptic('light');
    suppressClickUntil = Date.now() + 80;
    render();
  }
});
window.addEventListener('pointercancel', () => {
  if (!drag) return;
  const d = drag;
  drag = null;
  endDrag(d);
  doRender();
});

// ---------- «ПРОЁБАНО»: полноэкранный эффект, когда игрок сломался (фол) ----------
// Разбитое стекло рисуется один раз на canvas (трещины от точки удара и осколки между ними),
// а анимируется уже готовая картинка: это дёшево и не нагружает телефон.
function drawGlass(canvas) {
  const W = VW, H = VH;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const cx = W * rnd(0.38, 0.62);
  const cy = H * rnd(0.3, 0.5);
  const N = 15;
  const m = Math.min(W, H);
  const radii = [0.05, 0.11, 0.2, 0.33, 0.52, 0.85, 2.4].map((f) => f * m);
  const P = [];
  for (let i = 0; i < N; i++) {
    const a = ((i + rnd(-0.28, 0.28)) / N) * Math.PI * 2;
    const dx = Math.cos(a), dy = Math.sin(a);
    const row = [[cx, cy]];
    radii.forEach((R) => {
      const r = R * rnd(0.88, 1.12);
      const j = rnd(-0.06, 0.06) * R;
      row.push([cx + dx * r - dy * j, cy + dy * r + dx * j]);
    });
    P.push(row);
  }
  const poly = (pts) => { ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath(); };
  // осколки
  for (let i = 0; i < N; i++) {
    const nx = (i + 1) % N;
    for (let k = 0; k <= 5; k++) {
      poly(k === 0 ? [P[i][0], P[i][1], P[nx][1]] : [P[i][k], P[nx][k], P[nx][k + 1], P[i][k + 1]]);
      ctx.fillStyle = `rgba(${Math.random() < 0.25 ? '140,210,255' : '255,255,255'},${rnd(0.02, 0.15).toFixed(3)})`;
      ctx.fill();
    }
  }
  const rays = (dx, dy) => {
    ctx.beginPath();
    for (let i = 0; i < N; i++) P[i].forEach((q, k) => (k ? ctx.lineTo(q[0] + dx, q[1] + dy) : ctx.moveTo(q[0] + dx, q[1] + dy)));
    ctx.stroke();
  };
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = 3.2; rays(1.5, 2);
  ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 1.7; rays(0, 0);
  ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (let i = 0; i < N; i++) {
    const nx = (i + 1) % N;
    for (let k = 1; k <= 5; k++) { ctx.moveTo(P[i][k][0], P[i][k][1]); ctx.lineTo(P[nx][k][0], P[nx][k][1]); }
  }
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  ctx.beginPath(); ctx.arc(cx, cy, m * 0.03, 0, Math.PI * 2); ctx.fill();
}

// Общая «оболочка» эффекта: живёт не дольше 2 секунд, закрывается тапом по экрану.
const FX_MS = 2000;
let fxClose = null;
function mountFx(el, onClose) {
  if (fxClose) fxClose(true);
  document.body.appendChild(el);
  let closed = false;
  const close = (instant) => {
    if (closed) return;
    closed = true;
    fxClose = null;
    if (onClose) onClose();
    if (instant === true) { el.remove(); return; }
    el.classList.add('out');
    setTimeout(() => el.remove(), 300);
  };
  fxClose = close;
  el.addEventListener('click', (e) => { e.stopPropagation(); close(); });
  setTimeout(close, FX_MS - 300);
}

const plural = (n) => {
  const a = Math.abs(n) % 100, b = a % 10;
  return a > 10 && a < 15 ? 'очков' : b === 1 ? 'очко' : b >= 2 && b <= 4 ? 'очка' : 'очков';
};
const notify = (type) => { try { if (tg && tg.HapticFeedback) tg.HapticFeedback.notificationOccurred(type); } catch (e) { /* ignore */ } };

// Фол: «ПРОЁБАНО» и разбитое стекло. Показывается только тому, кто сломался.
function showFoulFx(delta) {
  const el = document.createElement('div');
  el.className = 'foulfx';
  const sub = delta < 0 ? `Вы сломались: ${fmt(delta)}` : 'Вы сломались';
  el.innerHTML = `<canvas class="ff-glass"></canvas><div class="ff-word">ПРОЁБАНО</div><div class="ff-sub">${sub}</div>`;
  drawGlass(el.querySelector('canvas'));
  mountFx(el);
  document.body.classList.add('shake');
  setTimeout(() => document.body.classList.remove('shake'), 500);
  notify('error');
}

// Салют: короткие вспышки на канвасе. Частицы считаются по времени кадра, поэтому на 120 Гц
// не ускоряются. Останавливается вместе с эффектом.
function fireworks(canvas, ms) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(VW * dpr);
  canvas.height = Math.round(VH * dpr);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const bursts = [0, 120, 300, 480, 700, 950, 1200].map((t, i) => ({
    t, x: VW * (i === 0 ? 0.5 : rnd(0.12, 0.88)), y: VH * (i === 0 ? 0.3 : rnd(0.1, 0.5)),
  }));
  const parts = [];
  const explode = (x, y) => {
    const hue = rnd(0, 360);
    for (let i = 0; i < 56; i++) {
      const ang = (i / 56) * Math.PI * 2 + rnd(0, 0.15);
      const sp = rnd(3, 8.8);
      parts.push({ x, y, px: x, py: y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 0, max: rnd(38, 62), h: hue + rnd(-25, 25) });
    }
  };
  let raf = 0, idx = 0, last = performance.now();
  const t0 = last;
  const step = (now) => {
    const dt = Math.min(3, (now - last) / 16.67);
    last = now;
    const el = now - t0;
    while (idx < bursts.length && el >= bursts[idx].t) { explode(bursts[idx].x, bursts[idx].y); idx++; }
    ctx.clearRect(0, 0, VW, VH);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const q of parts) {
      q.life += dt;
      q.px = q.x; q.py = q.y;
      q.vx *= Math.pow(0.97, dt);
      q.vy = q.vy * Math.pow(0.97, dt) + 0.07 * dt;
      q.x += q.vx * dt; q.y += q.vy * dt;
      const al = 1 - q.life / q.max;
      if (al <= 0) continue;
      ctx.strokeStyle = `hsla(${q.h},100%,62%,${al.toFixed(2)})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(q.px, q.py); ctx.lineTo(q.x, q.y); ctx.stroke();
    }
    for (let i = parts.length - 1; i >= 0; i--) if (parts[i].life >= parts[i].max) parts.splice(i, 1);
    if (el < ms) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

const WIN_WORDS = ['КРАСАВА!', 'АХУЕННО!', 'ЛЕГЕНДА!', 'ИМБА!', 'ЖЁСТКО!', 'ЗАБРАЛ!'];
function showWinFx(delta) {
  const word = WIN_WORDS[Math.floor(Math.random() * WIN_WORDS.length)];
  const size = Math.min(15, 130 / word.length).toFixed(1);
  const el = document.createElement('div');
  el.className = 'foulfx winfx';
  el.innerHTML = `<canvas class="ff-canvas"></canvas><div class="ff-word win" style="font-size:min(${size}vw,19vh)">${word}</div><div class="ff-sub">${fmt(delta)} ${plural(delta)}</div>`;
  const stop = fireworks(el.querySelector('canvas'), FX_MS - 100);
  mountFx(el, stop);
  notify('success');
}

// Решает, что показать именно этому игроку: фол, победа или ничего.
const fxShown = new Set();
function maybeResultFx() {
  if (!st || !me || st.phase !== 'showdown' || !st.result) return;
  const key = st.code + '|' + st.result.hand;
  if (fxShown.has(key)) return;
  fxShown.add(key);
  if (fxShown.size > 50) fxShown.delete(fxShown.values().next().value);
  const mineRes = st.result.players.find((p) => p.id === me.id);
  if (!mineRes) return;
  // небольшая пауза: сначала все успевают увидеть вскрытые карты
  if (mineRes.foul) setTimeout(() => showFoulFx(mineRes.delta), 500);
  else if (mineRes.delta > 0) setTimeout(() => showWinFx(mineRes.delta), 500);
}

// ---------- подключение ----------
function showEmoji(id, e) {
  const el = document.querySelector(`[data-pid="${id}"]`);
  const r = el ? el.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
  const b = document.createElement('div');
  b.className = 'fx-bubble';
  b.textContent = e;
  b.style.left = r.left + r.width / 2 + 'px';
  b.style.top = r.top + r.height / 2 + 'px';
  fxLayer.appendChild(b);
  setTimeout(() => b.remove(), 2500);
}

function connect() {
  const auth = initData ? { initData } : { devUser: { id: Number(devId), name: 'Игрок ' + devId } };
  // сразу WebSocket, без лишних polling-запросов; polling остаётся запасным вариантом
  socket = io({ auth, transports: ['websocket', 'polling'] });

  socket.on('connect', () => { ui.online = true; render(); });
  socket.on('disconnect', () => { ui.online = false; render(); });
  socket.on('connect_error', (err) => {
    ui.online = false;
    if (err && err.message === 'unauthorized') toast('Ошибка авторизации. Откройте игру через Telegram.');
    render();
  });
  socket.on('hello', (d) => {
    me = d.me;
    st = null;
    pend = { sig: '', place: [] };
    ui.busy = false;
    render();
    if (joinCode) {
      const code = joinCode;
      joinCode = '';
      socket.emit('room:join', { code }, (res) => { if (!res || !res.ok) toast((res && res.error) || 'Не удалось войти в комнату'); });
    }
  });
  socket.on('state', (s) => {
    st = s;
    offset = s.serverTime - Date.now();
    const sig = s.you && s.you.hand.length ? `${s.handNo}:${s.street}:${s.you.hand.map(cs).join(',')}` : '';
    if (sig !== pend.sig) {
      pend = { sig, place: [] };
      ui.selected = null;
      ui.busy = false;
    }
    render();
    maybeResultFx();
  });
  socket.on('left', () => {
    st = null;
    pend = { sig: '', place: [] };
    ui.modal = null;
    render();
  });
  socket.on('emoji', (d) => showEmoji(d.id, d.e));
}

fetch('/config').then((r) => r.json()).then((j) => { cfg = j; }).catch(() => {});
doRender();
if (initData || devId) connect();
})();
