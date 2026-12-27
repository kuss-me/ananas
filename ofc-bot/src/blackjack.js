'use strict';
const {deck}=require('./cards');
const {randomInt}=require('node:crypto');

function points(cards){
  const base=cards.reduce((n,c)=>n+(c.r===14?1:Math.min(10,c.r)),0);
  const soft=base<=11&&cards.some(c=>c.r===14);
  return {value:base+(soft?10:0),soft};
}
const natural=h=>!h.split&&h.cards.length===2&&points(h.cards).value===21;
const strength=h=>natural(h)?22:points(h.cards).value>21?0:points(h.cards).value;
const active=p=>p.hands.length>0;
const duel=r=>r.settings.variant==='duel';
const first=r=>r.players.findIndex(p=>p.online&&p.stack>0&&!p.leaving);
function begin(r){
  const seats=r.players.filter(p=>p.online&&p.stack>0&&!p.leaving);
  if(seats.length<(duel(r)?2:1)||!seats.some(p=>!p.bot23))throw Error('Недостаточно игроков с фишками');
  r.phase='playing';r.handNo++;r.result=null;r.street=0;
  r.button=(r.button+1)%r.players.length;
  // Each round uses six independent shuffled decks, interleaved by random draws.
  r.deck=Array.from({length:6},deck).flat();
  r.dealer=[];r.roundBet=Math.min(r.settings.minBet,...seats.map(p=>p.stack));
  for(const p of r.players){
    p.hands=[];p.index=0;p.total=0;p.last='';p.cards=[];
    p.skip=!seats.includes(p);
  }
  r.turn=first(r);
}
function draw(r){
  const i=randomInt(r.deck.length);
  const c=r.deck[i];r.deck[i]=r.deck.at(-1);r.deck.pop();return c;
}
function canDouble(r,p,h){
  return !duel(r)&&h.cards.length===2&&p.stack>=h.bet;
}
function canSplit(r,p,h){
  return canDouble(r,p,h)&&p.hands.length===1&&h.cards[0].r===h.cards[1].r;
}
function log(r,p,action,bet){
  p.last=action;
  r.moves24?.push({street:r.street,name:p.name,action,bet});
}
function action(r,id,data,automaticMove=false){
  const p=r.players[r.turn];
  if(r.phase!=='playing'||!p||p.id!==id)throw Error('Сейчас не ваш ход');
  const type=data.type;
  if(r.street===0){
    if(type==='skip'){
      p.skip=true;log(r,p,automaticMove?'Пропуск по таймеру':'Пропуск');
    }else{
      const bet=data.amount;
      const min=duel(r)?r.roundBet:Math.min(r.settings.minBet,p.stack);
      if(type!=='bet'||!Number.isSafeInteger(bet)||bet<min||bet>p.stack||duel(r)&&bet!==min)
        throw Error('Проверьте размер ставки');
      p.stack-=bet;p.total=bet;p.hands=[{cards:[],bet}];log(r,p,'Ставка',bet);
    }
    const next=r.players.findIndex(x=>!x.skip&&!active(x));
    if(next>=0){r.turn=next;return}
    const players=r.players.filter(active);
    if(!players.some(x=>!x.bot23)||players.length<(duel(r)?2:1)){
      for(const x of players){x.stack+=x.total;x.total=0;x.hands=[]}
      r.phase='result';r.result={cancelled:true,winners:[]};return;
    }
    for(let i=0;i<2;i++){
      for(const x of players)x.hands[0].cards.push(draw(r));
      if(!duel(r))r.dealer.push(draw(r));
    }
    r.street=1;r.turn=r.button;
    if(r.dealer.length&&natural({cards:r.dealer}))return finish(r);
    return advance(r);
  }
  const h=p.hands[p.index];
  if(type==='split'&&canSplit(r,p,h)){
    p.stack-=h.bet;p.total+=h.bet;
    const second={cards:[h.cards.pop(),draw(r)],bet:h.bet,split:true};
    h.split=true;h.cards.push(draw(r));p.hands.push(second);
    if(h.cards[0].r===14)h.done=second.done=true;
    log(r,p,'Сплит',h.bet);
  }else if(type==='double'&&canDouble(r,p,h)){
    p.stack-=h.bet;p.total+=h.bet;h.bet*=2;
    h.cards.push(draw(r));h.done=true;log(r,p,'Удвоение',h.bet);
  }else if(type==='hit'){
    h.cards.push(draw(r));log(r,p,'Ещё');
  }else if(type==='stand'){
    h.done=true;h.timedOut=automaticMove&&!p.leaving;log(r,p,h.timedOut?'Стоп по таймеру':'Стоп');
  }else throw Error('Действие недоступно');
  advance(r);
}
function advance(r){
  for(let n=0;n<r.players.length;n++){
    const i=(r.turn+n)%r.players.length,p=r.players[i];
    const index=p.hands.findIndex(h=>!h.done&&points(h.cards).value<21);
    if(index>=0){p.index=index;r.turn=i;return}
  }
  finish(r);
}
function finish(r){
  const players=r.players.filter(active);
  const winners=[];
  const dealerNatural=!duel(r)&&natural({cards:r.dealer});
  if(duel(r)){
    const best=Math.max(...players.map(p=>strength(p.hands[0])));
    const leaders=players.filter(p=>strength(p.hands[0])===best);
    const pot=players.reduce((s,p)=>s+p.total,0);
    leaders.forEach((p,i)=>{p.stack+=Math.floor(pot/leaders.length)+(i<pot%leaders.length?1:0)});
  }else{
    if(dealerNatural)r.moves24?.push({street:1,name:'Дилер',action:'Блэкджек с раздачи'});
    while(points(r.dealer).value<17)r.dealer.push(draw(r));
    const dealer=strength({cards:r.dealer});
    for(const p of players)for(const h of p.hands){
      const v=strength(h);
      const payout=!v||v<dealer?0:v===dealer?h.bet:natural(h)?Math.floor(h.bet*2.5):2*h.bet;
      h.delta=payout-h.bet;p.stack+=payout;
    }
  }
  for(const p of players){
    const amount=p.stack-r.startBalances[p.id];
    const label=p.hands.map(h=>natural(h)?'Блэкджек с раздачи':h.timedOut?strength(h)+' · Стоп по таймеру':strength(h)?String(strength(h)):'Перебор').join(' / ');
    winners.push({name:p.name,amount,label:label+' · '+(amount>0?'Победа':amount<0?'Поражение':'Ничья')});
  }
  r.phase='result';r.result={winners,dealerNatural};
}
function automatic(r){
  const p=r.players[r.turn];
  action(r,p.id,{type:r.street?'stand':'skip'},true);
}
function bot(r){
  const p=r.players[r.turn],level=p.level23;
  if(!r.street)return action(r,p.id,{type:'bet',amount:duel(r)?r.roundBet:Math.min(p.stack,r.settings.minBet)});
  const h=p.hands[p.index],{value,soft}=points(h.cards);
  const up=r.dealer[0]?.r,weak=up>=2&&up<=6;
  let type=value<(level==='easy'?15:17)?'hit':'stand';
  if(level==='hard'||level==='expert'){
    if(duel(r))type=value<17||soft&&value===17?'hit':'stand';
    else if(canSplit(r,p,h)&&[8,14].includes(h.cards[0].r))type='split';
    else if(canDouble(r,p,h)&&!soft&&(value===11||value===10&&up<10||value===9&&weak))type='double';
    else if(soft)type=value<18||value===18&&up>=9?'hit':'stand';
    else type=value<12||value<17&&(!weak||value===12&&up<4)?'hit':'stand';
    if(level==='expert'&&!duel(r)&&soft&&weak&&value>=15&&value<=18&&canDouble(r,p,h))type='double';
  }
  action(r,p.id,{type});
}
function view(r,id){
  const open=r.phase==='result';
  const p=r.players[r.turn],h=p?.hands?.[p.index];
  const turn=!open&&p?.id===id&&r.street===1;
  return {street:r.street,roundBet:r.roundBet,dealer:r.dealer.slice(0,open?undefined:1),
    pot:r.players.reduce((n,x)=>n+(x.total||0),0),
    canDouble:!!turn&&canDouble(r,p,h),canSplit:!!turn&&canSplit(r,p,h),
    players:r.players.map(x=>({
      id:x.id,name:x.name,photo:x.photo,online:x.online,stack:x.stack,total:x.total||0,
      last:x.last,index:x.index,skip:x.skip,
      hands:(x.hands||[]).map(hand=>!open&&duel(r)&&id!==x.id?
        {bet:hand.bet,hidden:true,cards:[]}:{...hand,value:points(hand.cards).value})
    }))};
}
module.exports={begin,action,automatic,bot,points,view};
