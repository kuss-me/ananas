import type { Board } from "../types.js";
import { evaluate, isRoyalFlush } from "./evaluate.js";

// Верх: пара 66 = 1 ... AA = 9; сет 222 = 10 ... AAA = 22
export function topRoyalty(cards: { r: number; s: string }[]): number {
  if (cards.length !== 3) return 0;
  const v = evaluate(cards as any);
  if (v.cat === 3) return 10 + (v.kickers[0] - 2);
  if (v.cat === 1 && v.kickers[0] >= 6) return v.kickers[0] - 5;
  return 0;
}

export function middleRoyalty(cards: { r: number; s: string }[]): number {
  if (cards.length !== 5) return 0;
  const v = evaluate(cards as any);
  if (isRoyalFlush(v)) return 50;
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

export function bottomRoyalty(cards: { r: number; s: string }[]): number {
  if (cards.length !== 5) return 0;
  const v = evaluate(cards as any);
  if (isRoyalFlush(v)) return 25;
  switch (v.cat) {
    case 8: return 15;
    case 7: return 10;
    case 6: return 6;
    case 5: return 4;
    case 4: return 2;
    default: return 0;
  }
}

export function totalRoyalties(b: Board): number {
  return topRoyalty(b.top) + middleRoyalty(b.middle) + bottomRoyalty(b.bottom);
}