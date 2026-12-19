import { createDeck, type Card } from "./cards.js";
import { compareHands, evaluate, type HandValue } from "./evaluate.js";
import type { Board } from "../types.js";

// Бот для Pineapple OFC.
// Идея: для каждого варианта хода (куда положить карты и что сбросить) разыгрываем
// много случайных «достроек» доски из неизвестных карт и берём вариант с лучшим
// средним результатом: роялти, шанс не сфолить, шанс попасть в Fantasyland.
// Сначала все варианты проверяются дёшево, затем лучшие уточняются.

export type Line = "top" | "middle" | "bottom";
const LINES: Line[] = ["top", "middle", "bottom"];
const CAP: Record<Line, number> = { top: 3, middle: 5, bottom: 5 };

export interface AiOpts {
  flEnabled: boolean; // есть ли смысл стремиться в Fantasyland
  decks: number; // сколько колод в игре (4 игрока = 2)
  effort?: number; // 1 = обычная сила, меньше = быстрее (для тестов)
}

export interface Move {
  place: { i: number; line: Line }[];
  discard: number; // -1 на первой улице
}

// ---------- оценка доски ----------

const FOUL = -9; // фол стоит ~6 очков скупа плюс роялти соперника

const isRoyal = (v: HandValue) => v.cat === 8 && v.kickers[0] === 14;

const topRoy = (v: HandValue): number =>
  v.cat === 3 ? 10 + (v.kickers[0] - 2) : v.cat === 1 && v.kickers[0] >= 6 ? v.kickers[0] - 5 : 0;

function midRoy(v: HandValue): number {
  if (isRoyal(v)) return 50;
  switch (v.cat) {
    case 8: return 30;
    case 7: return 20;
    case 6: return 12;
    case 5: return 8;
    case 4: return 4;
    case 3: return 2;
    default: return 0;
  }
}

function botRoy(v: HandValue): number {
  if (isRoyal(v)) return 25;
  switch (v.cat) {
    case 8: return 15;
    case 7: return 10;
    case 6: return 6;
    case 5: return 4;
    case 4: return 2;
    default: return 0;
  }
}

// Роялти по тем же таблицам, что и на сервере (сверяется тестом с engine/royalties.ts)
export function royaltiesOf(b: Board): number {
  return topRoy(evaluate(b.top)) + midRoy(evaluate(b.middle)) + botRoy(evaluate(b.bottom));
}

export function scoreBoard(b: Board, flEnabled: boolean): number {
  const t = evaluate(b.top);
  const m = evaluate(b.middle);
  const d = evaluate(b.bottom);
  if (compareHands(m, t) < 0 || compareHands(d, m) < 0) return FOUL;
  // роялти + небольшая награда за силу линий (помогает выигрывать линии у соперника)
  let s = topRoy(t) + midRoy(m) + botRoy(d) + 0.4 * d.cat + 0.3 * m.cat + 0.4 * t.cat + 0.02 * t.kickers[0];
  if (flEnabled) {
    if (t.cat === 3) s += 15;
    else if (t.cat === 1 && t.kickers[0] >= 12) s += 6 + (t.kickers[0] - 12) * 2; // QQ, KK, AA
  }
  return s;
}

// Оценка расстановки в Fantasyland: без фола, много роялти, лучше остаться в FL
function scoreFL(b: Board): number {
  const t = evaluate(b.top);
  const m = evaluate(b.middle);
  const d = evaluate(b.bottom);
  if (compareHands(m, t) < 0 || compareHands(d, m) < 0) return -60;
  const stay = t.cat === 3 || m.cat >= 6 || d.cat >= 7;
  return topRoy(t) + midRoy(m) + botRoy(d) + (stay ? 14 : 0) + 0.4 * d.cat + 0.3 * m.cat + 0.4 * t.cat;
}

// ---------- неизвестные карты ----------

function buildPool(decks: number, seen: Card[]): Card[] {
  const dead = new Map<string, number>();
  for (const c of seen) {
    const k = c.r + c.s;
    dead.set(k, (dead.get(k) ?? 0) + 1);
  }
  const pool: Card[] = [];
  for (let d = 0; d < decks; d++) {
    for (const c of createDeck()) {
      const k = c.r + c.s;
      const n = dead.get(k) ?? 0;
      if (n > 0) dead.set(k, n - 1);
      else pool.push(c);
    }
  }
  return pool;
}

// ---------- розыгрыш достроек ----------

function rollout(base: Board, pool: Card[], flEnabled: boolean, samples: number, perms: number): number {
  const slots: Line[] = [];
  for (const l of LINES) for (let k = base[l].length; k < CAP[l]; k++) slots.push(l);
  const open = slots.length;
  if (open === 0) return scoreBoard(base, flEnabled);

  const slotsDesc = slots.slice().reverse(); // сначала низ, затем середина, затем верх
  const work = pool.slice();
  const draw: Card[] = new Array(open);
  let sum = 0;

  for (let s = 0; s < samples; s++) {
    // случайные карты из колоды (частичный Фишер-Йейтс)
    for (let i = 0; i < open; i++) {
      const j = i + Math.floor(Math.random() * (work.length - i));
      const t = work[i];
      work[i] = work[j];
      work[j] = t;
      draw[i] = work[i];
    }
    let best = -Infinity;
    for (let p = 0; p < perms; p++) {
      let assign: Card[];
      let order: Line[];
      if (p === 0) {
        // «разумная» достройка: самые старшие карты вниз
        assign = draw.slice().sort((a, b) => b.r - a.r);
        order = slotsDesc;
      } else {
        assign = draw.slice();
        for (let i = assign.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const t = assign[i];
          assign[i] = assign[j];
          assign[j] = t;
        }
        order = slots;
      }
      const b: Board = { top: base.top.slice(), middle: base.middle.slice(), bottom: base.bottom.slice() };
      for (let i = 0; i < open; i++) b[order[i]].push(assign[i]);
      const sc = scoreBoard(b, flEnabled);
      if (sc > best) best = sc;
    }
    sum += best;
  }
  return sum / samples;
}

// ---------- варианты ходов ----------

interface Cand {
  place: { i: number; line: Line }[];
  discard: number;
  board: Board;
}

const cloneBoard = (b: Board): Board => ({ top: b.top.slice(), middle: b.middle.slice(), bottom: b.bottom.slice() });

function genPlacements(board: Board, hand: Card[], idxs: number[], discard: number, out: Cand[]) {
  const counts: Record<Line, number> = { top: board.top.length, middle: board.middle.length, bottom: board.bottom.length };
  const cur: { i: number; line: Line }[] = [];
  const rec = (k: number) => {
    if (k === idxs.length) {
      const b = cloneBoard(board);
      for (const x of cur) b[x.line].push(hand[x.i]);
      out.push({ place: cur.slice(), discard, board: b });
      return;
    }
    for (const l of LINES) {
      if (counts[l] >= CAP[l]) continue;
      counts[l]++;
      cur.push({ i: idxs[k], line: l });
      rec(k + 1);
      cur.pop();
      counts[l]--;
    }
  };
  rec(0);
}

function pickBest(cands: Cand[], pool: Card[], flEnabled: boolean, effort: number): Cand {
  if (cands.length === 1) return cands[0];
  let list = cands.map((c) => ({ c, v: 0 }));
  if (list.length > 28) {
    // грубая оценка всех вариантов, затем уточнение лучших
    const n1 = Math.max(2, Math.round(4 * effort));
    for (const x of list) x.v = rollout(x.c.board, pool, flEnabled, n1, 4);
    list.sort((a, b) => b.v - a.v);
    list = list.slice(0, 18);
  }
  const n2 = Math.max(4, Math.round(36 * effort));
  for (const x of list) x.v = rollout(x.c.board, pool, flEnabled, n2, 4) + Math.random() * 0.02;
  list.sort((a, b) => b.v - a.v);
  return list[0].c;
}

// Первая улица: 5 карт раскладываются по линиям
export function chooseFirst(board: Board, hand: Card[], seen: Card[], o: AiOpts): Move {
  const cands: Cand[] = [];
  genPlacements(board, hand, hand.map((_, i) => i), -1, cands);
  const best = pickBest(cands, buildPool(o.decks, seen), o.flEnabled, o.effort ?? 1);
  return { place: best.place, discard: -1 };
}

// Остальные улицы: из 3 карт две кладутся, одна уходит в сброс
export function chooseStreet(board: Board, hand: Card[], seen: Card[], o: AiOpts): Move {
  const cands: Cand[] = [];
  for (let d = 0; d < hand.length; d++) {
    genPlacements(board, hand, hand.map((_, i) => i).filter((i) => i !== d), d, cands);
  }
  const best = pickBest(cands, buildPool(o.decks, seen), o.flEnabled, o.effort ?? 1);
  return { place: best.place, discard: best.discard };
}

// ---------- Fantasyland ----------
// 14–17 карт, нужно выложить 13. Случайные расстановки + доводка обменами.
export function chooseFL(hand: Card[], effort = 1): { top: number[]; middle: number[]; bottom: number[] } {
  const n = hand.length;
  const toBoard = (a: number[]): Board => ({
    top: a.slice(0, 3).map((i) => hand[i]),
    middle: a.slice(3, 8).map((i) => hand[i]),
    bottom: a.slice(8, 13).map((i) => hand[i]),
  });
  const score = (a: number[]) => scoreFL(toBoard(a));

  const starts: { a: number[]; s: number }[] = [];
  const tries = Math.max(200, Math.round(1500 * effort));
  for (let t = 0; t < tries; t++) {
    const a = hand.map((_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    starts.push({ a, s: score(a) });
  }
  starts.sort((x, y) => y.s - x.s);

  let best = starts[0];
  for (const st of starts.slice(0, 4)) {
    const a = st.a.slice();
    let s = st.s;
    let improved = true;
    for (let pass = 0; improved && pass < 8; pass++) {
      improved = false;
      for (let i = 0; i < 13; i++) {
        for (let j = i + 1; j < n; j++) {
          [a[i], a[j]] = [a[j], a[i]];
          const ns = score(a);
          if (ns > s + 1e-9) {
            s = ns;
            improved = true;
          } else {
            [a[i], a[j]] = [a[j], a[i]];
          }
        }
      }
    }
    if (s > best.s) best = { a, s };
  }
  return { top: best.a.slice(0, 3), middle: best.a.slice(3, 8), bottom: best.a.slice(8, 13) };
}
