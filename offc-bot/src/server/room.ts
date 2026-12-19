import { randomInt } from "node:crypto";
import { createDeck, shuffle, type Card } from "../engine/cards.js";
import { evaluate } from "../engine/evaluate.js";
import { totalRoyalties } from "../engine/royalties.js";
import { isComplete, isFoul, scorePair, scoreTable, type PairResult } from "../engine/scoring.js";
import { chooseFL, chooseFirst, chooseStreet } from "../engine/ai.js";
import { emptyBoard, type Board, type RoomSettings } from "../types.js";

// Лёгкий шафл для автоходов (не требует криптостойкости, не нагружает event loop)
function fastShuffle<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export type Line = "top" | "middle" | "bottom";
export type Phase = "lobby" | "playing" | "showdown";

const LINES: Line[] = ["top", "middle", "bottom"];
const CAP: Record<Line, number> = { top: 3, middle: 5, bottom: 5 };
const AFK_KICK_MS = 90_000;
const BOT_NAMES = ["Макс", "Алиса"];

// Пауза «на раздумье» у бота, мс [от, до]. Изменяемый объект, чтобы тесты могли ускорить.
export const botTiming = {
  first: [1500, 2500] as [number, number],
  street: [1000, 2000] as [number, number],
  fl: [3000, 5000] as [number, number],
};
const NEXT_HAND_MS = 12_000;

export interface UserInfo {
  id: string;
  name: string;
  photo?: string;
}

export interface Player {
  id: string;
  name: string;
  photo?: string;
  connected: boolean;
  lastSeen: number;
  total: number;        // накопленные очки в комнате
  inHand: boolean;
  board: Board;
  hand: Card[];
  discards: Card[];
  toAct: boolean;
  deadline: number;     // мс, 0 = без ограничения
  done: boolean;
  fl: boolean;          // играет Fantasyland в этой раздаче
  flCards: number;
  nextFl: number;       // сколько карт получит в FL в следующей раздаче (0 = нет)
  leaving: boolean;
  isBot: boolean;
}

export interface HandResult {
  hand: number;
  players: {
    id: string;
    name: string;
    delta: number;
    foul: boolean;
    royalties: number;
    board: Board;
    wasFl: boolean;
    nextFl: number;
  }[];
  pairs: { a: string; b: string; r: PairResult }[];
}

export class Room {
  players: Player[] = [];
  hostId: string;
  phase: Phase = "lobby";
  buttonId = "";
  street = 0;
  handNo = 0;
  result: HandResult | null = null;
  nextHandAt = 0;
  lastActive = Date.now();

  private order: string[] = [];
  private turnPos = 0;
  private deck: Card[] = [];
  private ticker?: NodeJS.Timeout;
  private nextTimer?: NodeJS.Timeout;
  private botTimers = new Map<string, NodeJS.Timeout>();
  private decks = 1;

  constructor(
    readonly code: string,
    readonly settings: RoomSettings,
    host: UserInfo,
    private notify: (r: Room) => void,
    private onRemoved: (id: string) => void
  ) {
    this.hostId = host.id;
    this.seat(host);
    for (let i = 0; i < (settings.bots ?? 0); i++) {
      this.seat({ id: `bot:${code}:${i + 1}`, name: `Бот ${BOT_NAMES[i]}` }, true);
    }
  }

  // ---------- участники ----------

  get isFull(): boolean {
    return this.players.length >= this.settings.maxPlayers;
  }

  // есть ли хоть один живой человек онлайн (боты не считаются)
  hasConnected(): boolean {
    return this.players.some((p) => p.connected && !p.isBot);
  }

  private get(id: string): Player | undefined {
    return this.players.find((p) => p.id === id);
  }

  private touch() {
    this.lastActive = Date.now();
  }

  private seat(u: UserInfo, bot = false) {
    this.players.push({
      id: u.id,
      name: u.name,
      photo: u.photo,
      connected: true,
      lastSeen: Date.now(),
      total: 0,
      inHand: false,
      board: emptyBoard(),
      hand: [],
      discards: [],
      toAct: false,
      deadline: 0,
      done: false,
      fl: false,
      flCards: 0,
      nextFl: 0,
      leaving: false,
      isBot: bot,
    });
  }

  addPlayer(u: UserInfo): string | null {
    const ex = this.get(u.id);
    if (ex) {
      ex.leaving = false;
      ex.name = u.name;
      ex.photo = u.photo;
      this.setConnected(u.id, true);
      return null;
    }
    if (this.isFull) return "Комната заполнена";
    this.seat(u);
    this.touch();
    this.notify(this);
    return null;
  }

  setConnected(id: string, connected: boolean) {
    const p = this.get(id);
    if (!p) return;
    p.connected = connected;
    p.lastSeen = Date.now();
    if (p.toAct) p.deadline = this.deadlineFor(p, p.fl);
    this.touch();
    this.notify(this);
  }

  // true, если в комнате никого не осталось
  removePlayer(id: string): boolean {
    const p = this.get(id);
    if (!p) return !this.players.some((x) => !x.isBot && !x.leaving);
    if (this.phase === "playing" && p.inHand) {
      p.leaving = true;
      if (p.toAct) p.deadline = this.deadlineFor(p, p.fl);
    } else {
      this.dropPlayer(p);
    }
    this.fixHost();
    this.touch();
    this.notify(this);
    // комната пуста, когда не осталось живых людей (боты одни играть не будут)
    return !this.players.some((x) => !x.isBot && !x.leaving);
  }

  private dropPlayer(p: Player) {
    this.players = this.players.filter((x) => x !== p);
    this.onRemoved(p.id);
    this.fixHost();
  }

  private fixHost() {
    const host = this.get(this.hostId);
    if (host && !host.leaving) return;
    const humans = this.players.filter((p) => !p.isBot);
    const next = humans.find((p) => !p.leaving && p.connected) ?? humans.find((p) => !p.leaving);
    if (next) this.hostId = next.id;
  }

  destroy() {
    this.stopTicker();
    if (this.nextTimer) clearTimeout(this.nextTimer);
    for (const t of this.botTimers.values()) clearTimeout(t);
    this.botTimers.clear();
  }

  // ---------- старт раздачи ----------

  start(id: string): string | null {
    if (id !== this.hostId) return "Начать может только хозяин комнаты";
    if (this.phase === "playing") return "Игра уже идёт";
    const err = this.startHand();
    if (!err) {
      this.touch();
      this.notify(this);
    }
    return err;
  }

  private startHand(): string | null {
    if (this.players.length < 2) return "Нужно минимум 2 игрока";
    if (this.nextTimer) clearTimeout(this.nextTimer);
    this.nextHandAt = 0;
    this.result = null;
    this.handNo++;

    const n = this.players.length;
    const idx = this.players.findIndex((p) => p.id === this.buttonId);
    const btn = this.players[(idx + 1) % n];
    this.buttonId = btn.id;
    const bi = this.players.indexOf(btn);
    const rotated = Array.from({ length: n }, (_, k) => this.players[(bi + 1 + k) % n]);

    const decks = n >= 4 ? 2 : 1;
    this.decks = decks;
    this.deck = shuffle(Array.from({ length: decks }, () => createDeck()).flat());
    this.street = 0;
    this.turnPos = 0;

    for (const p of this.players) {
      p.inHand = true;
      p.board = emptyBoard();
      p.hand = [];
      p.discards = [];
      p.done = false;
      p.toAct = false;
      p.deadline = 0;
      p.leaving = false;
      p.fl = this.settings.fantasyland && p.nextFl > 0;
      p.flCards = p.fl ? p.nextFl : 0;
      p.nextFl = 0;
    }

    this.order = rotated.filter((p) => !p.fl).map((p) => p.id);
    this.phase = "playing";

    for (const p of this.players) {
      if (!p.fl) continue;
      p.hand = this.draw(p.flCards);
      p.toAct = true;
      p.deadline = this.deadlineFor(p, true);
    }

    this.beginTurn();
    this.startTicker();
    this.scheduleBots();
    return null;
  }

  private draw(n: number): Card[] {
    if (this.deck.length < n) this.deck.push(...shuffle(createDeck()));
    return this.deck.splice(0, n);
  }

  private deadlineFor(p: Player, fl: boolean): number {
    if (p.isBot) return 0; // у ботов нет таймера
    const now = Date.now();
    let ms = this.settings.turnTimerSec ? this.settings.turnTimerSec * 1000 : 0;
    if (fl && ms) ms = Math.max(60_000, ms * 2);
    if (p.leaving) return now + 1500;
    if (!p.connected) return now + (ms ? Math.min(ms, 15_000) : 15_000);
    return ms ? now + ms : 0;
  }

  private beginTurn() {
    if (this.street > 4 || this.turnPos >= this.order.length) return;
    const p = this.get(this.order[this.turnPos]);
    if (!p) return;
    p.hand = this.draw(this.street === 0 ? 5 : 3);
    p.toAct = true;
    p.deadline = this.deadlineFor(p, false);
    this.scheduleBots();
  }

  // ---------- боты ----------

  // Бот ходит с паузой, как живой игрок. Таймер на каждого бота ставится один раз.
  private scheduleBots() {
    for (const p of this.players) {
      if (!p.isBot || !p.toAct || this.botTimers.has(p.id)) continue;
      const [lo, hi] = p.fl ? botTiming.fl : this.street === 0 ? botTiming.first : botTiming.street;
      const t = setTimeout(() => {
        this.botTimers.delete(p.id);
        this.botMove(p.id);
      }, lo + Math.random() * (hi - lo));
      this.botTimers.set(p.id, t);
    }
  }

  // Всё, что бот честно видит: свои карты и сброс, открытые доски соперников
  private seenBy(p: Player): Card[] {
    const out: Card[] = [...p.board.top, ...p.board.middle, ...p.board.bottom, ...p.discards, ...p.hand];
    for (const o of this.players) {
      if (o === p || !o.inHand || o.fl) continue; // доски соперников в Fantasyland скрыты
      out.push(...o.board.top, ...o.board.middle, ...o.board.bottom);
    }
    return out;
  }

  private botMove(id: string) {
    if (this.phase !== "playing") return;
    const p = this.get(id);
    if (!p || !p.isBot || !p.toAct) return;
    const flEnabled = this.settings.fantasyland && this.settings.series;
    let err: string | null = null;
    try {
      if (p.fl) {
        err = this.placeFL(p, chooseFL(p.hand));
      } else {
        const o = { flEnabled, decks: this.decks };
        const seen = this.seenBy(p);
        const mv = this.street === 0 ? chooseFirst(p.board, p.hand, seen, o) : chooseStreet(p.board, p.hand, seen, o);
        err = this.placeNormal(p, mv);
      }
    } catch (e) {
      console.error("bot error:", e);
      err = "bot error";
    }
    if (err) this.autoPlay(p); // страховка: бот не должен подвесить игру
    this.touch();
    this.notify(this);
  }

  // ---------- ходы ----------

  place(id: string, payload: any): string | null {
    if (this.phase !== "playing") return "Раздача не идёт";
    const p = this.get(id);
    if (!p || !p.inHand) return "Вы не участвуете в раздаче";
    const err = p.fl ? this.placeFL(p, payload) : this.placeNormal(p, payload);
    if (!err) {
      this.touch();
      this.notify(this);
    }
    return err;
  }

  private placeNormal(p: Player, payload: any): string | null {
    if (!p.toAct) return "Сейчас не ваш ход";
    const hand = p.hand;
    const places = payload?.place;
    const need = this.street === 0 ? 5 : 2;
    if (!Array.isArray(places) || places.length !== need) return "Некорректный ход";

    const used = new Set<number>();
    const counts: Record<Line, number> = {
      top: p.board.top.length,
      middle: p.board.middle.length,
      bottom: p.board.bottom.length,
    };
    for (const x of places) {
      const line = x?.line as Line;
      if (!LINES.includes(line)) return "Некорректная линия";
      if (!Number.isInteger(x?.i) || x.i < 0 || x.i >= hand.length || used.has(x.i)) return "Некорректная карта";
      used.add(x.i);
      counts[line]++;
      if (counts[line] > CAP[line]) return "Линия заполнена";
    }

    let discardIdx = -1;
    if (this.street > 0) {
      const d = payload?.discard;
      if (!Number.isInteger(d) || d < 0 || d >= hand.length || used.has(d)) return "Некорректный сброс";
      discardIdx = d;
    }

    for (const x of places) p.board[x.line as Line].push(hand[x.i]);
    if (discardIdx >= 0) p.discards.push(hand[discardIdx]);

    p.hand = [];
    p.toAct = false;
    p.deadline = 0;
    p.done = isComplete(p.board);

    this.turnPos++;
    if (this.turnPos >= this.order.length) {
      this.turnPos = 0;
      this.street++;
    }
    if (this.street <= 4) this.beginTurn();
    this.checkFinish();
    return null;
  }

  private placeFL(p: Player, payload: any): string | null {
    if (!p.toAct) return "Вы уже расставили карты";
    const spec: Record<Line, number> = { top: 3, middle: 5, bottom: 5 };
    const used = new Set<number>();
    const board = emptyBoard();
    for (const l of LINES) {
      const arr = payload?.[l];
      if (!Array.isArray(arr) || arr.length !== spec[l]) return "Некорректная расстановка";
      for (const i of arr) {
        if (!Number.isInteger(i) || i < 0 || i >= p.hand.length || used.has(i)) return "Некорректная карта";
        used.add(i);
        board[l].push(p.hand[i]);
      }
    }
    p.discards = p.hand.filter((_, i) => !used.has(i));
    p.board = board;
    p.hand = [];
    p.toAct = false;
    p.deadline = 0;
    p.done = true;
    this.checkFinish();
    return null;
  }

  // ---------- автоход по таймеру ----------

  private autoPlay(p: Player) {
    if (!p.toAct) return;
    if (p.fl) this.autoFL(p);
    else this.autoNormal(p);
  }

  private autoNormal(p: Player) {
    const hand = p.hand;
    let idxs = hand.map((_, i) => i);
    let discard = -1;
    if (this.street > 0) {
      discard = idxs.reduce((m, i) => (hand[i].r < hand[m].r ? i : m), idxs[0]);
      idxs = idxs.filter((i) => i !== discard);
    }
    const left: Record<Line, number> = {
      top: 3 - p.board.top.length,
      middle: 5 - p.board.middle.length,
      bottom: 5 - p.board.bottom.length,
    };
    const place: { i: number; line: Line }[] = [];
    for (const i of idxs) {
      const opts = LINES.filter((l) => left[l] > 0);
      const total = opts.reduce((s, l) => s + left[l], 0);
      let r = randomInt(0, total);
      let pick = opts[0];
      for (const l of opts) {
        if (r < left[l]) {
          pick = l;
          break;
        }
        r -= left[l];
      }
      left[pick]--;
      place.push({ i, line: pick });
    }
    this.placeNormal(p, { place, discard });
  }

  // Простая авторасстановка: из случайных вариантов без фола берётся с лучшими роялти
  private autoFL(p: Player) {
    const idx = p.hand.map((_, i) => i);
    let best: number[] | null = null;
    let bestScore = -1;
    for (let t = 0; t < 1500; t++) {
      const s = fastShuffle(idx).slice(0, 13);
      const b: Board = {
        top: s.slice(0, 3).map((i) => p.hand[i]),
        middle: s.slice(3, 8).map((i) => p.hand[i]),
        bottom: s.slice(8, 13).map((i) => p.hand[i]),
      };
      if (isFoul(b)) continue;
      const sc = totalRoyalties(b);
      if (sc > bestScore) {
        bestScore = sc;
        best = s;
      }
    }
    if (!best) {
      best = [...idx].sort((a, b) => p.hand[b].r - p.hand[a].r).slice(0, 13).reverse();
    }
    this.placeFL(p, { top: best.slice(0, 3), middle: best.slice(3, 8), bottom: best.slice(8, 13) });
  }

  private startTicker() {
    this.stopTicker();
    this.ticker = setInterval(() => this.tick(), 1000);
  }

  private stopTicker() {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = undefined;
  }

  private tick() {
    if (this.phase !== "playing") return;
    const now = Date.now();
    let changed = false;
    for (const p of [...this.players]) {
      if (this.phase !== "playing") break;
      if (p.toAct && p.deadline > 0 && now >= p.deadline) {
        this.autoPlay(p);
        changed = true;
      }
    }
    if (changed) this.notify(this);
  }

  // ---------- вскрытие ----------

  private checkFinish() {
    if (this.phase !== "playing") return;
    const active = this.players.filter((p) => p.inHand);
    if (active.length && active.every((p) => p.done)) this.showdown();
  }

  private calcNextFl(p: Player, foul: boolean): number {
    if (!this.settings.fantasyland || !this.settings.series || foul) return 0;
    const top = evaluate(p.board.top);
    const mid = evaluate(p.board.middle);
    const bot = evaluate(p.board.bottom);
    if (p.fl) return top.cat === 3 || mid.cat >= 6 || bot.cat >= 7 ? 14 : 0;
    if (top.cat === 3) return 17;
    if (top.cat === 1 && top.kickers[0] >= 12) return 14 + (top.kickers[0] - 12);
    return 0;
  }

  private showdown() {
    this.stopTicker();
    this.phase = "showdown";

    const ps = this.players.filter((p) => p.inHand);
    const mode = this.settings.scoring;
    const deltas = scoreTable(ps.map((p) => p.board), mode);

    const pairs: HandResult["pairs"] = [];
    for (let i = 0; i < ps.length; i++) {
      for (let j = i + 1; j < ps.length; j++) {
        pairs.push({ a: ps[i].id, b: ps[j].id, r: scorePair(ps[i].board, ps[j].board, mode) });
      }
    }

    ps.forEach((p, i) => {
      p.total += deltas[i];
      const foul = isFoul(p.board);
      p.nextFl = this.calcNextFl(p, foul);
    });

    this.result = {
      hand: this.handNo,
      players: ps.map((p, i) => {
        const foul = isFoul(p.board);
        return {
          id: p.id,
          name: p.name,
          delta: deltas[i],
          foul,
          royalties: !foul && mode === "standard" ? totalRoyalties(p.board) : 0,
          board: p.board,
          wasFl: p.fl,
          nextFl: p.nextFl,
        };
      }),
      pairs,
    };

    const now = Date.now();
    for (const p of [...this.players]) {
      if (p.leaving || (!p.connected && now - p.lastSeen > AFK_KICK_MS)) this.dropPlayer(p);
    }

    if (this.settings.series && this.players.length >= 2 && this.hasConnected()) {
      this.nextHandAt = now + NEXT_HAND_MS;
      this.nextTimer = setTimeout(() => {
        if (this.phase === "showdown" && !this.startHand()) this.notify(this);
      }, NEXT_HAND_MS);
    }
  }

  // ---------- представление для клиента ----------

  view(forId: string) {
    const me = this.get(forId);
    const playing = this.phase === "playing";
    const turnId = playing && this.street <= 4 ? this.order[this.turnPos] ?? null : null;
    return {
      code: this.code,
      settings: this.settings,
      hostId: this.hostId,
      phase: this.phase,
      street: this.street,
      handNo: this.handNo,
      buttonId: this.buttonId,
      turnId,
      nextHandAt: this.nextHandAt,
      serverTime: Date.now(),
      players: this.players.map((p) => {
        const hidden = playing && p.inHand && p.fl && p.id !== forId;
        const showDisc = p.id === forId || this.phase === "showdown";
        return {
          id: p.id,
          name: p.name,
          photo: p.photo ?? null,
          connected: p.connected,
          total: p.total,
          inHand: p.inHand,
          bot: p.isBot,
          fl: p.fl,
          done: p.done,
          toAct: p.toAct,
          deadline: p.deadline,
          board: hidden ? null : p.board,
          discards: showDisc ? p.discards : [],
          discardN: hidden ? 0 : p.discards.length,
        };
      }),
      you: me
        ? {
            id: me.id,
            hand: me.toAct ? me.hand : [],
            mode: me.fl ? "fl" : this.street === 0 ? "first" : "street",
            flCards: me.flCards,
          }
        : null,
      result: this.result,
    };
  }
}