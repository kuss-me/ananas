import test from "node:test";
import assert from "node:assert/strict";
import { createDeck, shuffle, type Card } from "./cards.js";
import { scoreTable } from "./scoring.js";
import { isFoul } from "./scoring.js";
import { totalRoyalties } from "./royalties.js";
import { chooseFL, chooseFirst, chooseStreet, royaltiesOf, type Move } from "./ai.js";
import { emptyBoard, type Board } from "../types.js";

const OPTS = { flEnabled: true, decks: 1, effort: 0.3 };
const CAP = { top: 3, middle: 5, bottom: 5 } as const;

function validMove(board: Board, hand: Card[], mv: Move, street: boolean) {
  const used = new Set<number>();
  const counts = { top: board.top.length, middle: board.middle.length, bottom: board.bottom.length };
  for (const x of mv.place) {
    assert.ok(x.i >= 0 && x.i < hand.length && !used.has(x.i), "карта выбрана дважды или не из руки");
    used.add(x.i);
    counts[x.line]++;
    assert.ok(counts[x.line] <= CAP[x.line], "линия переполнена");
  }
  if (street) {
    assert.equal(mv.place.length, 2);
    assert.ok(mv.discard >= 0 && !used.has(mv.discard), "сброс совпал с выложенной картой");
  } else {
    assert.equal(mv.place.length, 5);
  }
}

test("роялти бота совпадают с серверными таблицами", () => {
  for (let t = 0; t < 400; t++) {
    const c = shuffle(createDeck()).slice(0, 13);
    const b: Board = { top: c.slice(0, 3), middle: c.slice(3, 8), bottom: c.slice(8, 13) };
    assert.equal(royaltiesOf(b), totalRoyalties(b));
  }
});

test("первая улица: ход корректен", () => {
  for (let t = 0; t < 5; t++) {
    const hand = shuffle(createDeck()).slice(0, 5);
    const mv = chooseFirst(emptyBoard(), hand, hand, OPTS);
    validMove(emptyBoard(), hand, mv, false);
  }
});

test("следующие улицы: ход и сброс корректны", () => {
  const deck = shuffle(createDeck());
  const board: Board = { top: [deck[0]], middle: [deck[1], deck[2]], bottom: [deck[3], deck[4]] };
  const hand = deck.slice(5, 8);
  const mv = chooseStreet(board, hand, [...deck.slice(0, 8)], OPTS);
  validMove(board, hand, mv, true);
});

test("Fantasyland: 13 разных карт, почти всегда без фола", () => {
  let fouls = 0;
  for (let t = 0; t < 12; t++) {
    const hand = shuffle(createDeck()).slice(0, 14 + (t % 4));
    const r = chooseFL(hand, 0.3);
    const all = [...r.top, ...r.middle, ...r.bottom];
    assert.equal(r.top.length, 3);
    assert.equal(r.middle.length, 5);
    assert.equal(r.bottom.length, 5);
    assert.equal(new Set(all).size, 13);
    assert.ok(all.every((i) => i >= 0 && i < hand.length));
    const b: Board = { top: r.top.map((i) => hand[i]), middle: r.middle.map((i) => hand[i]), bottom: r.bottom.map((i) => hand[i]) };
    if (isFoul(b)) fouls++;
  }
  assert.ok(fouls <= 1, `слишком много фолов в FL: ${fouls}`);
});

// Полная раздача на двоих: бот против бота или против случайного игрока
function seenBy(me: Board, other: Board, hand: Card[], disc: Card[]): Card[] {
  return [...me.top, ...me.middle, ...me.bottom, ...other.top, ...other.middle, ...other.bottom, ...hand, ...disc];
}
function randomMove(board: Board, hand: Card[], street: boolean): Move {
  const left = { top: 3 - board.top.length, middle: 5 - board.middle.length, bottom: 5 - board.bottom.length };
  const idxs = hand.map((_, i) => i);
  const discard = street ? Math.floor(Math.random() * hand.length) : -1;
  const place: Move["place"] = [];
  for (const i of idxs.filter((x) => x !== discard)) {
    const opts = (["top", "middle", "bottom"] as const).filter((l) => left[l] > 0);
    const l = opts[Math.floor(Math.random() * opts.length)];
    left[l]--;
    place.push({ i, line: l });
  }
  return { place, discard };
}

function playHand(smartA: boolean, smartB: boolean): { delta: number; foulA: boolean; foulB: boolean } {
  const deck = shuffle(createDeck());
  const B = [emptyBoard(), emptyBoard()];
  const D: Card[][] = [[], []];
  const smart = [smartA, smartB];
  for (let street = 0; street < 5; street++) {
    for (let p = 0; p < 2; p++) {
      const hand = deck.splice(0, street === 0 ? 5 : 3);
      const seen = seenBy(B[p], B[1 - p], hand, D[p]);
      let mv: Move;
      if (smart[p]) mv = street === 0 ? chooseFirst(B[p], hand, seen, OPTS) : chooseStreet(B[p], hand, seen, OPTS);
      else mv = randomMove(B[p], hand, street > 0);
      for (const x of mv.place) B[p][x.line].push(hand[x.i]);
      if (mv.discard >= 0) D[p].push(hand[mv.discard]);
    }
  }
  return { delta: scoreTable(B, "standard")[0], foulA: isFoul(B[0]), foulB: isFoul(B[1]) };
}

test("бот редко фолится и уверенно обыгрывает случайного игрока", () => {
  const N = 40;
  let sum = 0, botFouls = 0, rndFouls = 0;
  for (let t = 0; t < N; t++) {
    const r = playHand(true, false);
    sum += r.delta;
    if (r.foulA) botFouls++;
    if (r.foulB) rndFouls++;
  }
  console.log(`бот: фолов ${botFouls}/${N}, случайный игрок: ${rndFouls}/${N}, среднее ${(sum / N).toFixed(1)} очка за раздачу`);
  assert.ok(botFouls / N <= 0.25, "бот фолится слишком часто");
  assert.ok(sum / N > 3, "бот должен заметно выигрывать у случайного игрока");
});
