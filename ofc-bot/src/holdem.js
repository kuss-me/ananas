'use strict';

const {deck,best,compare,label} = require('./cards');

function next(players, after, test) {
  for (let n=1;n<=players.length;n++) {
    const i=(after+n)%players.length;
    if (test(players[i])) return i;
  }
  return -1;
}

function pay(p, amount, live=true) {
  const paid = Math.min(p.stack,amount);
  p.stack -= paid;
  p.total += paid;
  if (live) p.bet += paid;
}

function begin(room) {
  const p = room.players;
  const s = room.settings;

  if (p.filter(x=>x.stack>0 && x.online).length < 2)
    throw Error('Нужно минимум два игрока с фишками');

  room.deck = deck();
  room.board = [];
  room.result = null;
  room.phase = 'playing';
  room.street = 0;
  room.handNo++;

  for (const x of p) {
    x.cards = [];
    x.fold = !x.online || x.stack === 0;
    x.bet = 0;
    x.total = 0;
    x.actedAt = null;
    x.last = '';
  }

  room.button = next(p,room.button,x=>!x.fold);

  const heads = p.filter(x=>!x.fold).length === 2;
  const si = heads ? room.button :
    next(p,room.button,x=>!x.fold);
  const bi = next(p,si,x=>!x.fold);

  room.sbId = p[si].id;
  room.bbId = p[bi].id;

  for (let n=0;n<2;n++)
    for (const x of p)
      if (!x.fold) x.cards.push(room.deck.pop());

  for (const x of p)
    if (!x.fold) pay(x,s.ante,false);

  pay(p[si],s.sb);
  pay(p[bi],s.bb);

  room.price = s.bb;
  room.minRaise = s.bb;
  room.turn = bi;

  advance(room);
}

function eligibleRaise(room,p) {
  const opponent = room.players.some(
    x => x !== p && !x.fold && x.stack > 0
  );

  return opponent &&
    (p.actedAt === null ||
     room.price - p.actedAt >= room.minRaise);
}

function action(room,id,data) {
  if (room.phase !== 'playing') throw Error('Нет активной раздачи');

  const p = room.players[room.turn];

  if (!p || p.id !== id || p.fold || !p.stack)
    throw Error('Сейчас не ваш ход');

  const call = Math.max(0,room.price-p.bet);

  switch(data.type) {
    case 'fold':
      p.fold = true;
      p.last = 'Фолд';
      break;

    case 'check':
      if (call) throw Error('Нужно уравнять ставку');
      p.last = 'Чек';
      break;

    case 'call':
      if (!call) throw Error('Можно сделать чек');
      pay(p,call);
      p.last = p.stack ? 'Колл' : 'Олл-ин';
      break;

    case 'raise': {
      const amount=Number(data.amount);

      if (!Number.isSafeInteger(amount))
        throw Error('Некорректная сумма');

      const maximum=p.bet+p.stack;
      const minimum=room.price+room.minRaise;

      if (!eligibleRaise(room,p))
        throw Error('Повышение сейчас недоступно');

      if (amount<=room.price || amount>maximum)
        throw Error('Недопустимый размер ставки');

      if (amount<minimum && amount!==maximum)
        throw Error('Минимальная ставка: '+minimum);

      const delta=amount-room.price;

      if (delta>=room.minRaise) room.minRaise=delta;

      pay(p,amount-p.bet);
      room.price=amount;

      p.last = p.stack ? 'Рейз '+amount : 'Олл-ин';
      break;
    }

    default:
      throw Error('Неизвестное действие');
  }

  room.moves24?.push({street:room.street,name:p.name,action:p.last,bet:p.bet});
  p.actedAt=room.price;
  advance(room);
}

function advance(room) {
  const p=room.players;

  for (;;) {
    const alive=p.filter(x=>!x.fold);

    if (alive.length===1) {
      const pot=p.reduce((a,x)=>a+x.total,0);
      alive[0].stack+=pot;

      room.result={
        winners:[{
          name:alive[0].name,
          amount:pot,
          label:'Все соперники сбросили карты'
        }],
        reveal:false
      };

      room.phase='result';
      return;
    }

    const active=alive.filter(x=>x.stack>0);

    if (active.length===1) {
      const highestOpponent = Math.max(
        0,...alive.filter(x=>x!==active[0]).map(x=>x.bet)
      );
      room.price=Math.min(room.price,highestOpponent);
    }

    const i=next(p,room.turn,x=>
      !x.fold && x.stack>0 &&
      (x.bet<room.price ||
       (active.length>1 && x.actedAt===null))
    );

    if (i!==-1) {
      room.turn=i;
      return;
    }

    if (room.street===3) {
      showdown(room);
      return;
    }

    room.street++;
    room.deck.pop();

    const count=room.street===1 ? 3:1;

    for(let n=0;n<count;n++)
      room.board.push(room.deck.pop());

    room.price=0;
    room.minRaise=room.settings.bb;
    room.turn=room.button;

    for(const x of p) {
      x.bet=0;
      x.actedAt=null;
      x.last='';
    }
  }
}

function showdown(room) {
  const p=room.players;

  const levels=[...new Set(
    p.map(x=>x.total).filter(x=>x>0)
  )].sort((a,b)=>a-b);

  const values=new Map();

  for(const x of p)
    if(!x.fold) values.set(x.id,best([...x.cards,...room.board]));

  let previous=0;
  const won=new Map();

  for(const level of levels) {
    const contributors=p.filter(x=>x.total>=level);
    const amount=(level-previous)*contributors.length;
    previous=level;

    const eligible=contributors.filter(x=>!x.fold);

    if(!eligible.length) {
      const refund=amount/contributors.length;
      for(const x of contributors) x.stack+=refund;
      continue;
    }

    let winners=[eligible[0]];

    for(const x of eligible.slice(1)) {
      const c=compare(values.get(x.id),values.get(winners[0].id));

      if(c>0) winners=[x];
      else if(c===0) winners.push(x);
    }

    const order=x=>
      (p.indexOf(x)-room.button-1+p.length)%p.length;

    winners.sort((a,b)=>order(a)-order(b));

    const share=Math.floor(amount/winners.length);
    let remainder=amount%winners.length;

    for(const x of winners) {
      const prize=share+(remainder>0?1:0);
      remainder--;
      x.stack+=prize;
      won.set(x.id,(won.get(x.id)||0)+prize);
    }
  }

  room.result={
    winners:p.filter(x=>won.has(x.id)).map(x=>({
      name:x.name,
      amount:won.get(x.id),
      label:label(values.get(x.id))
    })),
    reveal:true
  };

  room.phase='result';
}

function view(room,id) {
  const p=room.players.find(x=>x.id===id);
  const playing=room.phase==='playing';

  return {
    board:room.board||[],
    street:room.street,
    price:room.price,
    minRaise:room.minRaise,
    buttonId:room.players[room.button]?.id,
    sbId:room.sbId,
    bbId:room.bbId,
    pot:playing
      ?room.players.reduce((s,x)=>s+x.total,0):0,
    call:playing?Math.max(0,room.price-p.bet):0,
    canRaise:playing && eligibleRaise(room,p) &&
      p.bet+p.stack>room.price,

    players:room.players.map(x=>({
      id:x.id,
      name:x.name,
      photo:x.photo,
      online:x.online,
      stack:x.stack,
      bet:x.bet||0,
      fold:!!x.fold,
      last:x.last||'',
      cards:x.id===id ||
        (room.phase==='result' && room.result?.reveal && !x.fold)
        ?x.cards||[]:[],
      count:x.cards?.length||0
    }))
  };
}

module.exports={begin,action,view,showdown};
