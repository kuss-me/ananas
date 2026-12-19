import "dotenv/config";
import express from "express";
import http from "node:http";
import path from "node:path";
import { randomInt } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Server } from "socket.io";
import { validateInitData, type TgUser } from "./auth.js";
import { Room, type UserInfo } from "./room.js";
import { createBot } from "./bot.js";
import type { RoomSettings } from "../types.js";

const BOT_TOKEN = process.env.BOT_TOKEN ?? "";
const WEBAPP_URL = process.env.WEBAPP_URL ?? "";
const BOT_USERNAME = process.env.BOT_USERNAME ?? "";
const APP_SHORT_NAME = process.env.APP_SHORT_NAME ?? "";
const PORT = Number(process.env.PORT ?? 3000);
const DEV_AUTH = process.env.DEV_AUTH === "1";

if (!BOT_TOKEN || !WEBAPP_URL) {
  console.error("Заполните BOT_TOKEN и WEBAPP_URL в .env");
  process.exit(1);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.disable("x-powered-by");
app.get("/health", (_req, res) => res.send("ok"));
app.get("/config", (_req, res) => res.json({ botUsername: BOT_USERNAME, appShortName: APP_SHORT_NAME }));
app.use(express.static(path.resolve(__dirname, "../../public")));

const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10_000, pingTimeout: 10_000 });

const rooms = new Map<string, Room>();
const userRoom = new Map<string, string>();
const sockCount = new Map<string, number>();
const lastEmoji = new Map<string, number>();
const EMOJIS = ["👍", "😂", "😮", "😡", "🔥", "👏", "😎", "🤝", "🖕", "💩", "🤡", "😈", "💀", "🤬", "😭", "🍀"];

function reply(ack: unknown, data: object) {
  if (typeof ack === "function") ack(data);
}

function broadcast(room: Room) {
  for (const p of room.players) if (!p.isBot) io.to("user:" + p.id).emit("state", room.view(p.id));
}

function newCode(): string {
  for (let i = 0; i < 200; i++) {
    const c = String(randomInt(1000, 10000));
    if (!rooms.has(c)) return c;
  }
  throw new Error("Нет свободных кодов комнат");
}

function toUserInfo(u: TgUser): UserInfo {
  const name = [u.first_name, u.last_name].filter(Boolean).join(" ").slice(0, 24) || "Игрок";
  return { id: String(u.id), name, photo: u.photo_url };
}

function sanitizeSettings(r: any): RoomSettings {
  const mp = Number(r?.maxPlayers);
  const t = Number(r?.turnTimerSec);
  const pv = Math.round(Number(r?.pointValue));
  const bots = (Number(r?.bots) === 2 ? 2 : Number(r?.bots) === 1 ? 1 : 0) as RoomSettings["bots"];
  // за столом должно хватать мест: сам игрок плюс все боты
  const seats = Math.max(mp === 3 || mp === 4 ? mp : 2, bots + 1);
  return {
    bots,
    maxPlayers: seats as RoomSettings["maxPlayers"],
    fantasyland: r?.fantasyland !== false,
    turnTimerSec: ([0, 30, 60, 90].includes(t) ? t : 60) as RoomSettings["turnTimerSec"],
    series: r?.series !== false,
    scoring: r?.scoring === "simple" ? "simple" : "standard",
    pointValue: Number.isFinite(pv) && pv >= 1 && pv <= 1000 ? pv : 1,
  };
}

function leaveRoom(id: string) {
  const code = userRoom.get(id);
  if (!code) return;
  userRoom.delete(id);
  const room = rooms.get(code);
  if (room) {
    const empty = room.removePlayer(id);
    if (empty) {
      room.destroy();
      rooms.delete(code);
    }
  }
  io.to("user:" + id).emit("left", { code });
}

function myRoom(id: string): Room | undefined {
  const code = userRoom.get(id);
  return code ? rooms.get(code) : undefined;
}

// Авторизация через подпись Telegram
io.use((socket, next) => {
  const a = socket.handshake.auth as { initData?: string; devUser?: { id: number; name?: string } };
  const tg = validateInitData(a?.initData ?? "", BOT_TOKEN);
  if (tg) {
    socket.data.user = toUserInfo(tg);
    return next();
  }
  if (DEV_AUTH && a?.devUser?.id) {
    socket.data.user = { id: "dev" + Number(a.devUser.id), name: String(a.devUser.name ?? "Dev").slice(0, 24) } as UserInfo;
    return next();
  }
  next(new Error("unauthorized"));
});

io.on("connection", (socket) => {
  const user = socket.data.user as UserInfo;
  const id = user.id;

  socket.join("user:" + id);
  sockCount.set(id, (sockCount.get(id) ?? 0) + 1);
  socket.emit("hello", { me: { id, name: user.name, photo: user.photo ?? null } });

  const cur = myRoom(id);
  if (cur) cur.setConnected(id, true);
  else userRoom.delete(id);

  socket.on("room:create", (raw, ack) => {
    leaveRoom(id);
    const code = newCode();
    const room = new Room(code, sanitizeSettings(raw), user, broadcast, (uid) => {
      if (userRoom.get(uid) === code) {
        userRoom.delete(uid);
        io.to("user:" + uid).emit("left", { code });
      }
    });
    rooms.set(code, room);
    userRoom.set(id, code);
    reply(ack, { ok: true, code });
    broadcast(room);
    // «только вы и боты»: свободных мест нет, ждать некого, раздаём сразу
    if (room.settings.bots > 0 && room.isFull) room.start(id);
  });

  socket.on("room:join", (raw, ack) => {
    const code = String(raw?.code ?? "").trim();
    const room = rooms.get(code);
    if (!room) return reply(ack, { ok: false, error: "Комната не найдена" });
    const already = userRoom.get(id) === code;
    if (!already && room.isFull) return reply(ack, { ok: false, error: "Комната заполнена" });
    if (!already) leaveRoom(id);
    const err = room.addPlayer(user);
    if (err) return reply(ack, { ok: false, error: err });
    userRoom.set(id, code);
    reply(ack, { ok: true, code });
    broadcast(room);
  });

  socket.on("room:leave", (_raw, ack) => {
    leaveRoom(id);
    reply(ack, { ok: true });
  });

  socket.on("room:start", (_raw, ack) => {
    const room = myRoom(id);
    if (!room) return reply(ack, { ok: false, error: "Вы не в комнате" });
    const err = room.start(id);
    reply(ack, err ? { ok: false, error: err } : { ok: true });
  });

  socket.on("game:place", (payload, ack) => {
    const room = myRoom(id);
    if (!room) return reply(ack, { ok: false, error: "Вы не в комнате" });
    const err = room.place(id, payload);
    reply(ack, err ? { ok: false, error: err } : { ok: true });
  });

  socket.on("chat:emoji", (raw) => {
    const room = myRoom(id);
    const e = String(raw?.e ?? "");
    if (!room || !EMOJIS.includes(e)) return;
    const now = Date.now();
    if (now - (lastEmoji.get(id) ?? 0) < 1000) return;
    lastEmoji.set(id, now);
    for (const p of room.players) io.to("user:" + p.id).emit("emoji", { id, e });
  });

  socket.on("disconnect", () => {
    const n = (sockCount.get(id) ?? 1) - 1;
    if (n > 0) {
      sockCount.set(id, n);
      return;
    }
    sockCount.delete(id);
    myRoom(id)?.setConnected(id, false);
  });
});

// Уборка пустых и заброшенных комнат
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const dead = room.players.length === 0 || (!room.hasConnected() && now - room.lastActive > 10 * 60_000);
    if (!dead) continue;
    room.destroy();
    for (const p of room.players) if (userRoom.get(p.id) === code) userRoom.delete(p.id);
    rooms.delete(code);
  }
}, 60_000);

server.listen(PORT, () => console.log(`Сервер запущен на порту ${PORT}`));

const bot = createBot(BOT_TOKEN, WEBAPP_URL);
bot.start({ drop_pending_updates: true }).catch((e) => console.error("Бот не запустился:", e));