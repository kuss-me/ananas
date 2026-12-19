import test from "node:test";
import assert from "node:assert/strict";
import { Room, botTiming } from "./room.js";
import { chooseFirst, chooseStreet } from "../engine/ai.js";
import type { Card } from "../engine/cards.js";
import type { RoomSettings } from "../types.js";

botTiming.first = [5, 10];
botTiming.street = [5, 10];
botTiming.fl = [5, 10];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mkSettings = (over: Partial<RoomSettings> = {}): RoomSettings => ({
  maxPlayers: 2, fantasyland: true, turnTimerSec: 0, series: false, scoring: "standard", pointValue: 1, bots: 1, ...over,
});

// «Человек» играет тем же ИИ через публичный метод place()
function humanTurn(room: Room, id: string) {
  const v: any = room.view(id);
  if (!v.you || !v.you.hand.length || v.you.mode === "fl") return false;
  const me = v.players.find((p: any) => p.id === id);
  const seen: Card[] = [...me.board.top, ...me.board.middle, ...me.board.bottom, ...me.discards, ...v.you.hand];
  for (const p of v.players) if (p.id !== id && p.board) seen.push(...p.board.top, ...p.board.middle, ...p.board.bottom);
  const o = { flEnabled: false, decks: 1, effort: 0.2 };
  const mv = v.you.mode === "first" ? chooseFirst(me.board, v.you.hand, seen, o) : chooseStreet(me.board, v.you.hand, seen, o);
  assert.equal(room.place(id, { place: mv.place, discard: mv.discard }), null);
  return true;
}

async function playToShowdown(room: Room, id: string, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (room.phase === "showdown") return;
    humanTurn(room, id);
    await sleep(15);
  }
  assert.fail("раздача не дошла до вскрытия");
}

test("бот садится за стол и сам доигрывает раздачу", async () => {
  const room = new Room("0001", mkSettings(), { id: "u1", name: "Игрок" }, () => {}, () => {});
  try {
    assert.equal(room.players.length, 2);
    assert.equal(room.players[1].isBot, true);
    assert.match(room.players[1].name, /^Бот /);
    assert.equal(room.isFull, true);
    assert.equal(room.start("u1"), null);
    await playToShowdown(room, "u1");
    const res = room.result!;
    assert.equal(res.players.length, 2);
    assert.equal(res.players.reduce((s, p) => s + p.delta, 0), 0, "очки за столом должны быть нулевой суммой");
    const bot = room.players.find((p) => p.isBot)!;
    assert.equal(bot.board.top.length + bot.board.middle.length + bot.board.bottom.length, 13);
  } finally {
    room.destroy();
  }
});

test("два бота и один человек: доигрывают вместе", async () => {
  const room = new Room("0002", mkSettings({ maxPlayers: 3, bots: 2 }), { id: "u1", name: "Игрок" }, () => {}, () => {});
  try {
    assert.equal(room.players.filter((p) => p.isBot).length, 2);
    assert.equal(room.start("u1"), null);
    await playToShowdown(room, "u1");
    assert.equal(room.result!.players.length, 3);
  } finally {
    room.destroy();
  }
});

test("серия: следующая раздача начинается сама, боты ходят дальше", async () => {
  const room = new Room("0003", mkSettings({ series: true, fantasyland: false }), { id: "u1", name: "Игрок" }, () => {}, () => {});
  try {
    assert.equal(room.start("u1"), null);
    await playToShowdown(room, "u1");
    assert.ok(room.nextHandAt > 0, "должен быть назначен автостарт следующей раздачи");
  } finally {
    room.destroy();
  }
});

test("боты не считаются людьми: комната пуста, когда ушёл последний человек", () => {
  const room = new Room("0004", mkSettings({ maxPlayers: 3, bots: 2 }), { id: "u1", name: "Игрок" }, () => {}, () => {});
  try {
    assert.equal(room.hasConnected(), true);
    room.setConnected("u1", false);
    assert.equal(room.hasConnected(), false, "боты не должны держать комнату живой");
    assert.equal(room.removePlayer("u1"), true);
  } finally {
    room.destroy();
  }
});

test("клиент видит бота: флаг bot, нет таймера, сброс скрыт до вскрытия", async () => {
  const room = new Room("0005", mkSettings(), { id: "u1", name: "Игрок" }, () => {}, () => {});
  try {
    room.start("u1");
    await sleep(120);
    const v: any = room.view("u1");
    const bot = v.players.find((p: any) => p.bot);
    assert.ok(bot);
    assert.equal(bot.deadline, 0);
    assert.deepEqual(bot.discards, []);
  } finally {
    room.destroy();
  }
});
