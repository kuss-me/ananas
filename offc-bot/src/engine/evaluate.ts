import type { Card } from "./cards.js";

// Категории: 0 старшая, 1 пара, 2 две пары, 3 сет, 4 стрит,
// 5 флеш, 6 фулл-хаус, 7 каре, 8 стрит-флеш
export interface HandValue {
  cat: number;
  kickers: number[];
}

export function evaluate(cards: Card[]): HandValue {
  const n = cards.length;
  if (n !== 3 && n !== 5) throw new Error("Нужно 3 или 5 карт");

  const counts = new Map<number, number>();
  for (const c of cards) counts.set(c.r, (counts.get(c.r) ?? 0) + 1);

  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const kickers = groups.map((g) => g[0]);
  const shape = groups.map((g) => g[1]).join("");

  if (n === 3) {
    if (shape === "3") return { cat: 3, kickers };
    if (shape === "21") return { cat: 1, kickers };
    return { cat: 0, kickers };
  }

  const flush = cards.every((c) => c.s === cards[0].s);
  let straightHigh = 0;
  if (groups.length === 5) {
    const rs = kickers; // уже по убыванию
    if (rs[0] - rs[4] === 4) straightHigh = rs[0];
    else if (rs.join() === "14,5,4,3,2") straightHigh = 5; // колесо A-2-3-4-5
  }

  if (straightHigh && flush) return { cat: 8, kickers: [straightHigh] };
  if (shape === "41") return { cat: 7, kickers };
  if (shape === "32") return { cat: 6, kickers };
  if (flush) return { cat: 5, kickers };
  if (straightHigh) return { cat: 4, kickers: [straightHigh] };
  if (shape === "311") return { cat: 3, kickers };
  if (shape === "221") return { cat: 2, kickers };
  if (shape === "2111") return { cat: 1, kickers };
  return { cat: 0, kickers };
}

// > 0 если a сильнее b, < 0 если слабее, 0 при равенстве
export function compareHands(a: HandValue, b: HandValue): number {
  if (a.cat !== b.cat) return a.cat - b.cat;
  const len = Math.max(a.kickers.length, b.kickers.length);
  for (let i = 0; i < len; i++) {
    const d = (a.kickers[i] ?? 0) - (b.kickers[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export const isRoyalFlush = (v: HandValue) => v.cat === 8 && v.kickers[0] === 14;