import type { Board, ScoringMode } from "../types.js";
import { compareHands, evaluate } from "./evaluate.js";
import { totalRoyalties } from "./royalties.js";

export function isComplete(b: Board): boolean {
  return b.top.length === 3 && b.middle.length === 5 && b.bottom.length === 5;
}

// Фол: нарушен порядок «низ >= середина >= верх»
export function isFoul(b: Board): boolean {
  if (!isComplete(b)) return false;
  const t = evaluate(b.top);
  const m = evaluate(b.middle);
  const d = evaluate(b.bottom);
  return compareHands(m, t) < 0 || compareHands(d, m) < 0;
}

export interface PairResult {
  a: number; // очки игрока A против B (у B то же со знаком минус)
  lines: [number, number, number]; // верх, середина, низ: +1 / 0 / -1 с точки зрения A
  scoop: 0 | 1 | -1;
  royaltyA: number;
  royaltyB: number;
  foulA: boolean;
  foulB: boolean;
}

// Система 1-6: по 1 очку за линию, +3 за скуп (итого 6) и разница роялти.
// Упрощённый режим: только линии и скуп, без роялти.
export function scorePair(A: Board, B: Board, mode: ScoringMode = "standard"): PairResult {
  const foulA = isFoul(A);
  const foulB = isFoul(B);
  const useRoy = mode === "standard";
  const royA = foulA || !useRoy ? 0 : totalRoyalties(A);
  const royB = foulB || !useRoy ? 0 : totalRoyalties(B);

  if (foulA && foulB) {
    return { a: 0, lines: [0, 0, 0], scoop: 0, royaltyA: 0, royaltyB: 0, foulA, foulB };
  }
  if (foulA) {
    return { a: -6 - royB, lines: [-1, -1, -1], scoop: -1, royaltyA: 0, royaltyB: royB, foulA, foulB };
  }
  if (foulB) {
    return { a: 6 + royA, lines: [1, 1, 1], scoop: 1, royaltyA: royA, royaltyB: 0, foulA, foulB };
  }

  const cmp = (x: Board["top"], y: Board["top"]) => Math.sign(compareHands(evaluate(x), evaluate(y)));
  const lines: [number, number, number] = [
    cmp(A.top, B.top),
    cmp(A.middle, B.middle),
    cmp(A.bottom, B.bottom),
  ];
  const sum = lines[0] + lines[1] + lines[2];
  const scoop = sum === 3 ? 1 : sum === -3 ? -1 : 0;
  const a = sum + scoop * 3 + (royA - royB);
  return { a, lines, scoop, royaltyA: royA, royaltyB: royB, foulA, foulB };
}

// Результат за столом: каждый играет с каждым
export function scoreTable(boards: Board[], mode: ScoringMode = "standard"): number[] {
  const res = boards.map(() => 0);
  for (let i = 0; i < boards.length; i++) {
    for (let j = i + 1; j < boards.length; j++) {
      const r = scorePair(boards[i], boards[j], mode);
      res[i] += r.a;
      res[j] -= r.a;
    }
  }
  return res;
}