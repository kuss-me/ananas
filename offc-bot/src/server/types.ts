import type { Card } from "./engine/cards.js";

export type ScoringMode = "standard" | "simple";

export interface RoomSettings {
  maxPlayers: 2 | 3 | 4;
  fantasyland: boolean;
  turnTimerSec: 0 | 30 | 60 | 90; // 0 = без таймера
  series: boolean;                // true = бесконечная серия партий
  scoring: ScoringMode;
  pointValue: number;             // цена очка в виртуальных фишках
  bots: 0 | 1 | 2;                // сколько ботов сидит за столом
}

export interface Board {
  top: Card[];     // до 3 карт
  middle: Card[];  // до 5 карт
  bottom: Card[];  // до 5 карт
}

export const emptyBoard = (): Board => ({ top: [], middle: [], bottom: [] });