
'use strict';

const {best,compare}=require('./cards');

const LEVELS={
  easy:{
    samples:5,
    error:.34,
    aggression:.24,
    bluff:.12,
    loose:.23
  },

  normal:{
    samples:12,
    error:.17,
    aggression:.35,
    bluff:.08,
    loose:.10
  },

  hard:{
    samples:26,
    error:.08,
    aggression:.48,
    bluff:.10,
    loose:.04
  },

  expert:{
    samples:48,
    error:.035,
    aggression:.58,
    bluff:.13,
    loose:.015
  }
};

function random(){
  return Math.random();
}

function clamp(n,min,max){
  return Math.max(min,Math.min(max,n));
}

function unseen(cards){

  const known=new Set(
    cards.map(c=>c.r+':'+c.s)
  );

  const result=[];

  for(const s of ['s','h','d','c']){

    for(let r=2;r<=14;r++){

      if(!known.has(r+':'+s))
        result.push({r,s});
    }
  }

  return result;
}

function sample(pool,count){

  const cards=pool.slice();

  for(let i=0;i<count;i++){

    const j=i+Math.floor(
      random()*(cards.length-i)
    );

    [cards[i],cards[j]]=[cards[j],cards[i]];
  }

  return cards.slice(0,count);
}

function preflop(hand){

  let a=hand[0].r;
  let b=hand[1].r;

  if(a<b) [a,b]=[b,a];

  const suited=hand[0].s===hand[1].s;
  const gap=a-b;

  if(a===b)
    return clamp(.48+a*.031,0,.95);

  let score=.12+(a+b)/38;

  if(suited) score+=.06;

  if(gap===1) score+=.055;
  else if(gap===2) score+=.025;

  if(gap>=5) score-=.09;

  if(a===14) score+=.04;

  if(a>=11&&b>=10) score+=.05;

  return clamp(score,.12,.92);
}

function equity(hand,board,opponents,samples){

  const pool=unseen([...hand,...board]);

  const count=Math.max(
    1,
    Math.min(9,opponents)
  );

  let points=0;

  for(let i=0;i<samples;i++){

    const extra=5-board.length;

    const drawn=sample(
      pool,
      extra+count*2
    );

    const shared=[
      ...board,
      ...drawn.slice(0,extra)
    ];

    const mine=best([...hand,...shared]);

    let tied=1;
    let lost=false;

    for(let p=0;p<count;p++){

      const start=extra+p*2;

      const other=best([
        drawn[start],
        drawn[start+1],
        ...shared
      ]);

      const c=compare(mine,other);

      if(c<0){
        lost=true;
        break;
      }

      if(c===0) tied++;
    }

    if(!lost) points+=1/tied;
  }

  return points/samples;
}

function decision(info){

  const config=LEVELS[info.level]||LEVELS.normal;

  const {
    hand,board,opponents,
    stack,bet,price,
    minRaise,pot,bb,
    canRaise,position
  }=info;

  const call=Math.min(
    stack,
    Math.max(0,price-bet)
  );

  const maximum=stack+bet;

  const odds=call/(pot+call||1);

  let chance=equity(
    hand,
    board,
    opponents,
    config.samples
  );

  if(board.length===0){

    const strength=preflop(hand);
    const adjusted=strength/
      (1+Math.max(0,opponents-1)*.36);

    chance=chance*.65+adjusted*.35;
  }

  const noise=(random()-.5)*config.error;

  const positionBonus=position*.025;

  const estimate=clamp(
    chance+noise+positionBonus,
    0,1
  );

  const fair=1/(opponents+1);

  const strong=estimate>
    Math.max(fair*1.35,.48);

  const premium=estimate>
    Math.max(fair*1.7,.72);

  const bluff=
    opponents<=2&&
    random()<config.bluff&&
    call<=Math.max(bb,pot*.25);

  const pressure=call/Math.max(stack,1);

  const wantsRaise=
    premium||
    (strong&&random()<config.aggression)||
    bluff;

  if(canRaise&&maximum>price&&wantsRaise){

    const multiplier=premium?
      .85:
      bluff?.55:.65;

    const size=Math.max(
      minRaise,
      Math.round((pot+call)*multiplier)
    );

    let target=Math.min(
      maximum,
      price+size
    );

    if(premium&&stack<pot*1.3)
      target=maximum;

    if(
      target>price&&
      (target>=price+minRaise||
       target===maximum)
    ){
      return {
        type:'raise',
        amount:target
      };
    }
  }

  if(call===0)
    return {type:'check'};

  if(estimate+config.loose>=odds){

    if(
      pressure>.8&&
      !strong&&
      estimate<.43&&
      random()>.3
    ){
      return {type:'fold'};
    }

    return {type:'call'};
  }

  if(
    info.level==='easy'&&
    random()<.3
  ){
    return {type:'call'};
  }

  return {type:'fold'};
}

module.exports={
  decision,
  equity,
  preflop,
  unseen,
  LEVELS
};
