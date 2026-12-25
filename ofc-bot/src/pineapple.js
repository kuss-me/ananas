'use strict';

const {deck,evaluate,compare} = require('./cards');

const LINES=['top','middle','bottom'];
const CAPS={top:3,middle:5,bottom:5};

function begin(room) {
  if(room.players.length<2 || room.players.length>3)
    throw Error('Ананас: нужно 2–3 игрока');

  if(room.players.some(x=>!x.online))
    throw Error('Дождитесь подключения всех игроков');

  if(room.settings.wallet&&room.players.some(x=>x.stack<=0))
    throw Error('Для новой раздачи игрок без фишек должен выйти из-за стола');

  room.phase='playing';
  room.deck=deck();
  room.street=0;
  room.handNo++;
  room.result=null;
  room.button=(room.button+1)%room.players.length;

  for(const p of room.players) {
    p.board={top:[],middle:[],bottom:[]};
    p.fantasy=p.nextFantasy||0;
    p.nextFantasy=0;
    p.discards=[];
    p.cards=[];
  }

  deal(room);
}

function deal(room) {
  const n=room.street===0 ? 5:3;

  for(const p of room.players) {
    if(p.fantasy&&room.street>0)continue;
    p.cards=room.deck.splice(0,p.fantasy||n);
    p.done=false;
  }

  advance(room,room.button);
}

// Set fantasy boards privately before anyone shows open cards.
function advance(room,after){
  for(const fantasy of [true,false]){
    for(let n=1;n<=room.players.length;n++){
      const i=(after+n)%room.players.length;
      const p=room.players[i];
      if(!p.done&&!!p.fantasy===fantasy){
        room.turn=i;
        return true;
      }
    }
  }
  return false;
}

function action(room,id,data) {
  if(room.phase!=='playing') throw Error('Партия завершена');

  const p=room.players[room.turn];

  if(!p || p.id!==id) throw Error('Сейчас не ваш ход');

  const expected=p.fantasy?13:room.street===0?5:2;
  const moves=data.moves;

  if(!Array.isArray(moves)||moves.length!==expected)
    throw Error('Неверное количество карт');

  const used=new Set();

  const target={
    top:[...p.board.top],
    middle:[...p.board.middle],
    bottom:[...p.board.bottom]
  };

  for(const move of moves) {
    if(!move || !LINES.includes(move.line))
      throw Error('Некорректная линия');

    const i=move.i;

    if(!Number.isInteger(i)||!p.cards[i]||used.has(i))
      throw Error('Некорректная карта');

    used.add(i);

    if(target[move.line].length>=CAPS[move.line])
      throw Error('Линия заполнена');

    target[move.line].push(p.cards[i]);
  }

  for(let i=0;i<p.cards.length;i++)
    if(!used.has(i)) p.discards.push(p.cards[i]);

  room.moves24?.push({street:room.street,name:p.name,action:p.fantasy?"Фантазия · "+p.fantasy:moves.map(m=>
    ({top:'верх',middle:'центр',bottom:'низ'})[m.line]).join(', ')});
  p.board=target;
  p.cards=[];
  p.done=true;

  if(advance(room,room.turn))return;
  if(room.street===4||room.players.every(x=>x.fantasy)) finish(room);
  else {
    room.street++;
    deal(room);
  }
}

function automatic(room) {
  const p=room.players[room.turn];
  const moves=require('./ofc-bot').choose(p.board,p.cards,'expert',room.settings.royalties);
  action(room,p.id,{moves});
}

function royalties(values) {
  const [t,m,b]=values;

  let top=0;

  if(t[0]===1 && t[1]>=6) top=t[1]-5;
  if(t[0]===3) top=t[1]+8;

  const middle=[0,0,0,2,4,8,12,20,30][m[0]];
  const bottom=[0,0,0,0,2,4,6,10,15][b[0]];

  return top+
    (m[0]===8&&m[1]===14?50:middle)+
    (b[0]===8&&b[1]===14?25:bottom);
}

// Settle net OFC points once. When a loser runs out of chips, distribute
// the actual pot proportionally, breaking tied remainders after the button.
function settle(points,stacks,rate,button){
  const chips=points.map((v,i)=>v<0?-Math.min(-v*rate,stacks[i]):0);
  const pot=-chips.reduce((a,b)=>a+b,0);
  const weight=points.reduce((a,b)=>a+Math.max(0,b),0);
  if(!weight) return chips;
  const winners=[];
  let left=pot;
  for(const [i,n] of points.entries()){
    if(n<=0) continue;
    chips[i]=Math.floor(pot*n/weight);
    left-=chips[i];
    winners.push({i,remainder:pot*n%weight,order:(i-button-1+points.length)%points.length});
  }
  winners.sort((a,b)=>b.remainder-a.remainder||a.order-b.order);
  for(let i=0;i<left;i++) chips[winners[i].i]++;
  return chips;
}

function fantasyAward(values,active){
  const [top,middle,bottom]=values;
  if(compare(bottom,middle)<0||compare(middle,top)<0)return 0;
  if(active)return top[0]===3||bottom[0]>=7?14:0;
  if(top[0]===3)return 17;
  return top[0]===1&&top[1]>=12?top[1]+2:0;
}

function finish(room) {
  const p=room.players;

  const hands=p.map(x=>{
    const v=LINES.map(l=>evaluate(x.board[l]));
    const foul=compare(v[2],v[1])<0 || compare(v[1],v[0])<0;

    return {
      v,
      foul,
      royalty:foul||!room.settings.royalties?0:royalties(v),
      delta:0
    };
  });

  for(let i=0;i<p.length;i++) {
    for(let j=i+1;j<p.length;j++) {
      const a=hands[i],b=hands[j];
      let score=0;

      if(a.foul!==b.foul) score=a.foul?-6:6;
      else if(!a.foul) {
        for(let l=0;l<3;l++)
          score+=Math.sign(compare(a.v[l],b.v[l]));

        if(Math.abs(score)===3) score*=2;
      }

      score+=a.royalty-b.royalty;

      a.delta+=score;
      b.delta-=score;
    }
  }

  const chips=room.settings.wallet
    ?settle(hands.map(h=>h.delta),p.map(x=>x.stack),room.settings.pointValue,room.button)
    :null;
  room.result={
    winners:p.map((x,i)=>{
      const h=hands[i];

      x.nextFantasy=fantasyAward(h.v,x.fantasy);
      const bonus=x.nextFantasy?' · '+(x.fantasy?'Удержание':'Фантазия')+' ×'+x.nextFantasy:'';
      x.score+=h.delta;
      if(chips) x.stack+=chips[i];

      return {
        name:x.name,
        amount:h.delta,
        ...(chips?{chips:chips[i]}:{}),
        label:h.foul?'Фол':'Роялти: '+h.royalty+bonus
      };
    })
  };

  room.phase='result';
}

function view(room,id) {
  return {
    street:room.street,
    players:room.players.map(x=>({
      id:x.id,
      name:x.name,
      photo:x.photo,
      online:x.online,
      score:x.score,
      stack:x.stack,
      fantasy:x.fantasy||0,
      nextFantasy:x.nextFantasy||0,
      board:x.fantasy&&x.id!==id&&room.phase==='playing'
        ?{top:[],middle:[],bottom:[]}:x.board,
      done:x.done,
      cards:x.id===id?x.cards||[]:[],
      discards:x.id===id?x.discards||[]:[]
    }))
  };
}

module.exports={begin,action,automatic,view,settle,fantasyAward,royalties};
