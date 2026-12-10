import { randomInt } from "node:crypto";

export type Suit = "c" | "d" | "h" | "s";
export interface Card {
  r: number; // 2..14 (14 = туз)
  s: Suit;
}

export const SUITS: Suit[] = ["c", "d", "h", "s"];

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const s of SUITS) {
    for (let r = 2; r <= 14; r++) deck.push({ r, s });
  }
  return deck;
}

// Фишер-Йейтс на криптографическом генераторе
export function shuffle<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const RANK_CHARS = "23456789TJQKA";
export function cardToString(c: Card): string {
  return RANK_CHARS[c.r - 2] + c.s;
}
export function cardFromString(str: string): Card {
  const r = RANK_CHARS.indexOf(str[0]) + 2;
  if (r < 2) throw new Error("bad card " + str);
  return { r, s: str[1] as Suit };
}