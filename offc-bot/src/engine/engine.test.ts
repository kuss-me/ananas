import test from "node:test";
import assert from "node:assert/strict";
import { cardFromString } from "./cards.js";
import { compareHands, evaluate } from "./evaluate.js";
import { bottomRoyalty, topRoyalty } from "./royalties.js";
import { isFoul, scorePair } from "./scoring.js";
import type { Board } from "../types.js";

const h = (s: string) => s.split(" ").map(cardFromString);

test("стрит-колесо A-2-3-4-5", () => {
  const v = evaluate(h("As 2d 3c 4h 5s"));
  assert.equal(v.cat, 4);
  assert.deepEqual(v.kickers, [5]);
});

test("фулл-хаус сильнее флеша", () => {
  const fh = evaluate(h("Ks Kd Kc 2h 2s"));
  const fl = evaluate(h("As Ks Qs Js 9s"));
  assert.ok(compareHands(fh, fl) > 0);
});

test("фол: пара королей сверху сильнее пары троек в середине", () => {
  const b: Board = {
    top: h("Ks Kd 2c"),
    middle: h("3s 3d 4c 5h 9s"),
    bottom: h("2h 2d 7c 8s Jd"),
  };
  assert.equal(isFoul(b), true);
});

test("роялти: QQ сверху = 7, роял-флеш внизу = 25", () => {
  assert.equal(topRoyalty(h("Qs Qd 2c")), 7);
  assert.equal(bottomRoyalty(h("As Ks Qs Js Ts")), 25);
});

test("скуп в упрощённом режиме = 6 очков", () => {
  const A: Board = { top: h("9s 8d 2c"), middle: h("As Ad 3c 4h 7s"), bottom: h("Kh Kd Kc 5s 6s") };
  const B: Board = { top: h("7c 5d 2h"), middle: h("Ac Jd 9h 6d 3s"), bottom: h("Ah Jh 9d 8c 4c") };
  const r = scorePair(A, B, "simple");
  assert.equal(r.a, 6);
  assert.equal(r.scoop, 1);
  assert.equal(r.foulA, false);
  assert.equal(r.foulB, false);
});