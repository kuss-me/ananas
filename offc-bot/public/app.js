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
const EMOJIS = ['👍', '😂', '😮', '😡', '🔥', '👏', '😎', '🤝'];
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

// ---------- состояние ----------
let socket = null;
let cfg = { botUsername: '', appShortName: '' };
let me = null;
let st = null;
let offset = 0;
let joinCode = '';
const ui = { modal: null, emoji: false, selected: null, busy: false, online: false, codeInput: '' };
const form = { maxPlayers: 2, fantasyland: true, turnTimerSec: 60, series: true, scoring: 'standard', pointValue: 1 };
let pend = { sig: '', place: [] };
const seen = new Set();
let fresh = [];
let drag = null;
let pendingRender = false;
let suppressClickUntil = 0;

const qs = new URLSearchParams(location.search);
const initData = (tg && tg.initData) || '';
const devId = qs.get('dev');
const startParam = (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param) || qs.get('room') || '';
if (/^\d{4}$/.test(startParam)) joinCode = startParam;

const myPlayer = () => (st && me ? st.players.find((p) => p.id === me.id) : null);
const need = () => (st.you.mode === 'fl' ? 13 : st.you.mode === 'first' ? 5 : 2);
const canAct = () => !!(st && st.phase === 'playing' && st.you && st.you.hand.length > 0 && !ui.busy);
const nowSrv = () => Date.now() + offset;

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
  if (key && !seen.has(key)) {
    cls += ' deal';
    fresh.push(key);
    if (delay) style = ` style="--d:${delay}s"`;
  }
  return `<div class="${cls}"${style} ${attrs || ''}><span class="r">${rankStr(c.r)}</span><span class="s">${SUIT[c.s]}</span></div>`;
}

function avatar(p, big) {
  const ini = esc(([...String(p.name)][0] || '?').toUpperCase());
  const img = p.photo ? `<img src="${esc(p.photo)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
  return `<span class="ava${big ? ' lg' : ''}" style="--h:${hue(p.id)}">${ini}${img}</span>`;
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
  let t = p.fl && base ? Math.max(60000, base * 2) : base;
  const rem = Math.max(0, p.deadline - nowSrv());
  return Math.max(t, rem, 1000);
}

function seatHtml(p, isMe) {
  const playing = st.phase === 'playing';
  const turn = playing && p.toAct;
  const pv = st.settings.pointValue;
  const bal = p.total * pv;
  const dealer = st.buttonId === p.id ? '<span class="dbtn">D</span>' : '';
  const fl = playing && p.fl && p.inHand ? '<span class="flb">FL</span>' : '';
  const bar = !isMe && turn && p.deadline > 0
    ? `<div class="tbar" data-deadline="${p.deadline}" data-total="${timerTotal(p)}"><i></i></div>` : '';
  const body = p.inHand || st.phase === 'showdown'
    ? `<div class="board">${boardHtml(p, isMe)}</div>`
    : '<div class="wait">ждёт следующую раздачу</div>';
  return `<div class="seat${isMe ? ' me' : ''}${turn ? ' turn' : ''}${p.connected ? '' : ' off'}" data-pid="${p.id}">
    <div class="shead">${avatar(p)}<span class="sname">${esc(p.name)}${isMe ? ' (вы)' : ''}</span>${dealer}${fl}</div>
    <div class="sbal ${bal > 0 ? 'pos' : bal < 0 ? 'neg' : ''}">${fmt(bal)}${pv > 1 ? ' 🪙' : ''}</div>
    ${bar}${body}</div>`;
}

function headerHtml() {
  return `<div class="top">
    <button class="chip glass" data-act="leave-ask">‹ Выйти</button>
    <button class="chip glass code-chip" data-act="share">#${st.code} ⤴</button>
    <div class="grow"></div>
    <button class="chip glass" data-act="emoji-toggle">😊</button>
    <button class="chip glass" data-act="rules">?</button></div>`;
}

function settingsTags(s) {
  return [
    `👥 до ${s.maxPlayers}`,
    s.turnTimerSec ? `⏱ ${s.turnTimerSec} с` : '⏱ без таймера',
    s.scoring === 'standard' ? 'Стандарт 1-6 + роялти' : 'Без роялти',
    s.series ? 'Серия партий' : 'Одна партия',
    s.fantasyland && s.series ? 'Fantasyland' : 'Без Fantasyland',
    `🪙 ${s.pointValue} за очко`,
  ].map((t) => `<span class="tag">${t}</span>`).join('');
}

function homeScreen() {
  return `<div class="screen">
    <div class="hero"><div class="logo">♠</div><h1>Китайский покер</h1><p>Pineapple OFC · играйте с друзьями в Telegram</p></div>
    <div class="glass pad row">${avatar(me, true)}<div class="grow"><b>${esc(me.name)}</b><div class="hint">Вы в игре</div></div></div>
    <button class="btn primary big" data-act="create-open">Создать комнату</button>
    <div class="glass join"><input id="code" inputmode="numeric" maxlength="4" placeholder="Код комнаты" value="${esc(ui.codeInput)}">
      <button class="btn" data-act="join">Войти</button></div>
    <button class="btn ghost" data-act="rules">Правила и подсказки</button></div>`;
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
  return `${headerHtml()}<div class="screen">
    <div class="glass pad"><div class="hint" style="text-align:center">Код комнаты</div><div class="code">${st.code}</div>
      <div class="actions" style="margin-top:8px"><button class="btn primary" data-act="share">Пригласить</button>
      <button class="btn" data-act="copy-link">Скопировать ссылку</button></div></div>
    <div class="glass pad"><div class="tags">${settingsTags(s)}</div>
      ${s.fantasyland && !s.series ? '<div class="hint" style="margin-top:8px">Fantasyland работает только в режиме серии.</div>' : ''}</div>
    <div style="display:flex;flex-direction:column;gap:8px">${rows}</div>
    ${isHost
      ? `<button class="btn primary big" data-act="start" ${n < 2 ? 'disabled' : ''}>Начать игру (${n})</button>
         <div class="hint" style="text-align:center">${n < 2 ? 'Нужно минимум 2 игрока.' : 'Можно начинать, даже если не все места заняты.'}</div>`
      : '<div class="hint" style="text-align:center">Ждём, пока хозяин начнёт игру…</div>'}</div>`;
}

function emojiPanel() {
  return `<div class="emojis">${EMOJIS.map((e) => `<button data-act="emoji" data-e="${e}">${e}</button>`).join('')}</div>`;
}

function actDock() {
  const y = st.you;
  const hand = y.hand;
  const n = need();
  const placed = pend.place.length;
  const used = new Set(pend.place.map((x) => x.i));
  const meP = myPlayer();
  const title = y.mode === 'first' ? `Расставьте 5 карт (${placed}/5)`
    : y.mode === 'street' ? `Поставьте 2 карты, третья уйдёт в сброс (${placed}/2)`
    : `Fantasyland: расставьте 13 из ${hand.length} (${placed}/13)`;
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
      if (cmpHands(m, t) < 0 || cmpHands(d, m) < 0) warn = '<div class="warn">⚠ Фол: низ должен быть не слабее середины, а середина не слабее верха</div>';
    }
  }
  const timer = meP && meP.deadline > 0
    ? `<div class="tline"><span>Ваш ход</span><span data-deadline="${meP.deadline}"></span></div>
       <div class="tbar" data-deadline="${meP.deadline}" data-total="${timerTotal(meP)}"><i></i></div>` : '';
  return `${ui.emoji ? emojiPanel() : ''}${timer}<div class="dock-title">${title}</div>
    <div class="hand${hand.length > 5 ? ' many' : ''}">${handHtml}</div>${warn}
    <div class="actions"><button class="btn" data-act="reset" ${placed ? '' : 'disabled'}>Сбросить</button>
    <button class="btn primary" data-act="submit" ${placed === n && !ui.busy ? '' : 'disabled'}>Готово</button></div>`;
}

function resultDock() {
  const r = st.result;
  const pv = st.settings.pointValue;
  const isHost = st.hostId === me.id;
  if (!r) return '<div class="dock-title">Вскрытие</div>';
  const rows = r.players.map((p) => {
    const badges = [
      p.foul ? '<span class="badge bad">ФОЛ</span>' : '',
      p.royalties > 0 ? `<span class="badge">роялти +${p.royalties}</span>` : '',
      p.nextFl > 0 ? `<span class="badge gold">FL ↻ ${p.nextFl}</span>` : '',
    ].join('');
    return `<div class="res">${avatar({ id: p.id, name: p.name })}<div class="nm"><b>${esc(p.name)}${p.id === me.id ? ' (вы)' : ''}</b><div class="sub">${badges}</div></div>
      <div class="delta ${p.delta > 0 ? 'pos' : p.delta < 0 ? 'neg' : ''}">${fmt(p.delta)}${pv > 1 ? `<small>${fmt(p.delta * pv)} 🪙</small>` : ''}</div></div>`;
  }).join('');
  const dot = (v, n) => `<span class="d ${v > 0 ? 'w' : v < 0 ? 'l' : 't'}">${n}</span>`;
  const vs = r.pairs.filter((x) => x.a === me.id || x.b === me.id).map((x) => {
    const mine = x.a === me.id;
    const o = r.players.find((p) => p.id === (mine ? x.b : x.a));
    const s = mine ? 1 : -1;
    const L = x.r.lines.map((v) => v * s);
    const scoop = x.r.scoop * s;
    return `<div class="vs">против ${esc(o ? o.name : '?')}: ${dot(L[0], 'В')}${dot(L[1], 'С')}${dot(L[2], 'Н')}${scoop > 0 ? ' скуп!' : scoop < 0 ? ' вас скупили' : ''}</div>`;
  }).join('');
  let foot = '';
  if (st.nextHandAt > 0) foot += `<div class="hint" style="text-align:center" data-next="${st.nextHandAt}"></div>`;
  const canStart = st.players.length >= 2;
  if (isHost) foot += `<button class="btn primary" data-act="start" ${canStart ? '' : 'disabled'}>${st.settings.series ? 'Раздать сейчас' : 'Новая раздача'}</button>`;
  else if (!st.settings.series) foot += '<div class="hint" style="text-align:center">Ждём, пока хозяин начнёт новую раздачу…</div>';
  if (!canStart) foot += '<div class="hint" style="text-align:center">Ждём соперников…</div>';
  return `${ui.emoji ? emojiPanel() : ''}<div class="dock-title">Раздача №${r.hand}</div>${rows}${vs}${foot}`;
}

function dockHtml() {
  let inner;
  if (st.phase === 'showdown') inner = resultDock();
  else {
    const meP = myPlayer();
    if (!meP || !meP.inHand) inner = `${ui.emoji ? emojiPanel() : ''}<div class="dock-title">Вы сядете за стол в следующей раздаче</div>`;
    else if (st.you && st.you.hand.length) inner = actDock();
    else {
      const t = st.players.find((p) => p.id === st.turnId);
      const text = meP.done ? 'Карты расставлены. Ждём остальных…' : t ? `Ходит ${esc(t.name)}…` : 'Ждём ходов соперников…';
      const timer = t && t.deadline > 0 ? `<div class="tline"><span></span><span data-deadline="${t.deadline}"></span></div>` : '';
      inner = `${ui.emoji ? emojiPanel() : ''}${timer}<div class="dock-title">${text}</div>`;
    }
  }
  return `<div class="dock glass">${inner}</div>`;
}

function tableScreen() {
  const opps = st.players.filter((p) => p.id !== me.id);
  const meP = myPlayer();
  let mid;
  if (st.phase === 'showdown') mid = '<b>Вскрытие</b>';
  else {
    const t = st.players.find((p) => p.id === st.turnId);
    const stage = st.street <= 4 ? `Улица ${st.street + 1} из 5` : 'Fantasyland';
    mid = `Раздача №${st.handNo} · ${stage}${t ? ` · ходит <b>${esc(t.name)}</b>` : ''}`;
  }
  const oppsHtml = opps.length
    ? `<div class="opps n${Math.min(opps.length, 3)}" style="--n:${opps.length}">${opps.map((p) => seatHtml(p, false)).join('')}</div>`
    : '<div class="opps n0">Ждём соперников…</div>';
  return `${headerHtml()}<div class="table-wrap"><div class="table"><div class="felt">
    ${oppsHtml}<div class="mid"><span class="wm">OFC</span>${mid}</div>${meP ? seatHtml(meP, true) : ''}
    </div></div></div>${dockHtml()}`;
}

function segHtml(key, type, opts, cur, disabled) {
  return `<div class="seg">${opts.map((o) =>
    `<button data-act="f" data-k="${key}" data-t="${type}" data-v="${o[0]}" class="${String(cur) === String(o[0]) ? 'on' : ''}" ${disabled ? 'disabled' : ''}>${o[1]}</button>`).join('')}</div>`;
}

function modalHtml() {
  if (ui.modal === 'create') {
    return `<div class="overlay" data-act="close"><div class="modal glass" data-stop="1">
      <h2>Новая комната</h2>
      <h4>Игроков за столом</h4>${segHtml('maxPlayers', 'n', [[2, '2'], [3, '3'], [4, '4']], form.maxPlayers)}
      <div class="hint" style="margin-top:6px">Начать можно и в неполном составе, от 2 игроков.</div>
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
    return `<div class="overlay" data-act="close"><div class="modal glass rules" data-stop="1">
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
      <p>Перетащите карту на нужный ряд или коснитесь карты, а затем ряда. Золотая рамка означает карту, которую можно вернуть касанием. Когда всё расставлено, нажмите «Готово». При истечении таймера ход делается автоматически.</p>
      <div class="actions" style="margin-top:14px"><button class="btn primary" data-act="close">Понятно</button></div>
    </div></div>`;
  }
  if (ui.modal === 'leave') {
    return `<div class="overlay" data-act="close"><div class="modal glass" data-stop="1">
      <h2>Выйти из комнаты?</h2>
      <p class="mut">Если раздача идёт, ваши карты доиграются автоматически.</p>
      <div class="actions"><button class="btn" data-act="close">Остаться</button><button class="btn danger" data-act="leave">Выйти</button></div>
    </div></div>`;
  }
  return '';
}

// ---------- отрисовка ----------
function render() {
  if (drag && drag.moved) { pendingRender = true; return; }
  pendingRender = false;
  fresh = [];
  const felt = root.querySelector('.felt');
  const scr = root.querySelector('.screen');
  const keepFelt = felt ? felt.scrollTop : 0;
  const keepScr = scr ? scr.scrollTop : 0;

  let html;
  if (!initData && !devId) {
    html = `<div class="screen" style="justify-content:center;text-align:center"><div class="hero"><div class="logo">♠</div><h1>Откройте игру в Telegram</h1>
      <p>Найдите бота и нажмите «Играть» или откройте ссылку-приглашение.</p></div></div>`;
  } else if (!me) {
    html = '<div class="screen" style="justify-content:center;text-align:center"><div class="hero"><div class="logo">♠</div><p>Подключение…</p></div></div>';
  } else if (!st) html = homeScreen();
  else if (st.phase === 'lobby') html = waitScreen();
  else html = tableScreen();

  const banner = ui.online ? '' : '<div class="banner">Нет соединения. Переподключаемся…</div>';
  root.innerHTML = banner + html + modalHtml();
  fresh.forEach((k) => seen.add(k));
  if (seen.size > 4000) seen.clear();

  const f2 = root.querySelector('.felt');
  if (f2) f2.scrollTop = keepFelt;
  const s2 = root.querySelector('.screen');
  if (s2) s2.scrollTop = keepScr;
  tick();
}

function tick() {
  const t = nowSrv();
  document.querySelectorAll('[data-deadline]').forEach((el) => {
    const rem = Math.max(0, +el.dataset.deadline - t);
    if (el.classList.contains('tbar')) {
      const f = Math.min(1, rem / (+el.dataset.total || 1));
      const i = el.firstElementChild;
      i.style.width = f * 100 + '%';
      i.style.background = f > 0.5 ? '#4ade80' : f > 0.2 ? '#ffd166' : '#ff6b7a';
    } else el.textContent = Math.ceil(rem / 1000) + ' с';
  });
  document.querySelectorAll('[data-next]').forEach((el) => {
    const rem = Math.max(0, Math.ceil((+el.dataset.next - t) / 1000));
    el.textContent = `Следующая раздача через ${rem} с`;
  });
}
setInterval(tick, 250);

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
    case 'create-open': ui.modal = 'create'; render(); break;
    case 'rules': ui.modal = 'rules'; render(); break;
    case 'leave-ask': ui.modal = 'leave'; render(); break;
    case 'close': ui.modal = null; render(); break;
    case 'f': {
      const t = el.dataset.t;
      const v = el.dataset.v;
      form[el.dataset.k] = t === 'n' ? Number(v) : t === 'b' ? v === 'true' : v;
      if (el.dataset.k === 'series' && !form.series) form.fantasyland = false;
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
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const c = e.target.closest('[data-hand]');
  if (!c || !canAct() || pend.place.length >= need()) return;
  drag = { i: Number(c.dataset.hand), x: e.clientX, y: e.clientY, moved: false, el: c, ghost: null, line: null };
});
window.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.moved) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
    drag.moved = true;
    const g = drag.el.cloneNode(true);
    g.id = 'ghost';
    g.classList.remove('sel', 'deal', 'hcard');
    g.style.setProperty('--cw', getComputedStyle(drag.el).width);
    document.body.appendChild(g);
    drag.ghost = g;
    drag.el.classList.add('lifted');
    haptic('light');
  }
  e.preventDefault();
  const gx = e.clientX;
  const gy = e.clientY - 40;
  drag.ghost.style.left = gx + 'px';
  drag.ghost.style.top = gy + 'px';
  const el = document.elementFromPoint(gx, gy);
  const ln = el && el.closest ? el.closest('[data-line]') : null;
  drag.line = ln ? ln.dataset.line : null;
  document.querySelectorAll('.line.over').forEach((x) => { if (x !== ln) x.classList.remove('over'); });
  if (ln) ln.classList.add('over');
}, { passive: false });
window.addEventListener('pointerup', () => {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.moved) {
    suppressClickUntil = Date.now() + 300;
    if (d.ghost) d.ghost.remove();
    document.querySelectorAll('.line.over').forEach((x) => x.classList.remove('over'));
    if (d.line) placeCard(d.i, d.line);
    else render();
  } else {
    ui.selected = ui.selected === d.i ? null : d.i;
    haptic('light');
    suppressClickUntil = Date.now() + 250;
    render();
  }
});
window.addEventListener('pointercancel', () => {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.ghost) d.ghost.remove();
  document.querySelectorAll('.line.over').forEach((x) => x.classList.remove('over'));
  render();
});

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
  socket = io({ auth });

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
render();
if (initData || devId) connect();
})();