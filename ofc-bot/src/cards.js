'use strict';

const { randomInt } = require('node:crypto');

const NAMES = [
  'Старшая карта',
  'Пара',
  'Две пары',
  'Сет',
  'Стрит',
  'Флеш',
  'Фулл-хаус',
  'Каре',
  'Стрит-флеш'
];

function deck() {
  const cards = [];
  for (const s of ['s','h','d','c']) {
    for (let r = 2; r <= 14; r++) cards.push({ r, s });
  }
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

function compare(a,b) {
  for (let i = 0; i < Math.max(a.length,b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d;
  }
  return 0;
}

function evaluate(cards) {
  if (![3,5].includes(cards.length)) {
    throw Error('Ожидалось 3 или 5 карт');
  }

  const counts = new Map();

  for (const c of cards) {
    counts.set(c.r, (counts.get(c.r) || 0) + 1);
  }

  const groups = [...counts.entries()].sort(
    (a,b) => b[1] - a[1] || b[0] - a[0]
  );

  const ranks = groups.map(x => x[0]);
  const shape = groups.map(x => x[1]).join('');

  if (cards.length === 3) {
    if (shape === '3') return [3,...ranks];
    if (shape === '21') return [1,...ranks];
    return [0,...ranks];
  }

  const flush = cards.every(c => c.s === cards[0].s);
  let straight = 0;

  if (ranks.length === 5) {
    if (ranks[0] - ranks[4] === 4) straight = ranks[0];
    if (ranks.join(',') === '14,5,4,3,2') straight = 5;
  }

  if (straight && flush) return [8, straight];
  if (shape === '41') return [7,...ranks];
  if (shape === '32') return [6,...ranks];
  if (flush) return [5,...ranks];
  if (straight) return [4,straight];
  if (shape === '311') return [3,...ranks];
  if (shape === '221') return [2,...ranks];
  if (shape === '2111') return [1,...ranks];

  return [0,...ranks];
}

function best(cards) {
  if (cards.length < 5 || cards.length > 7) {
    throw Error('Нужно от пяти до семи карт');
  }

  let result = null;

  function pick(start, chosen) {
    if (chosen.length === 5) {
      const value = evaluate(chosen);
      if (!result || compare(value,result) > 0) result = value;
      return;
    }

    for (let i=start; i<cards.length; i++) {
      pick(i+1,[...chosen,cards[i]]);
    }
  }

  pick(0,[]);
  return result;
}

function label(value) {
  if (value[0] === 8 && value[1] === 14) return 'Роял-флеш';
  return NAMES[value[0]];
}

module.exports = {
  deck, evaluate, compare, best, label
};
