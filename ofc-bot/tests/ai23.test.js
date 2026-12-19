
'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');

const ai=require('../src/ai23');
const holdem=require('../src/holdem');

function cards(text){

  return text.split(' ').map(x=>({

    r:Number(x.slice(0,-1)),

    s:x.slice(-1)
  }));
}

test('AI: неизвестная колода исключает известные карты',()=>{

  const hand=cards('14s 14h');

  const pool=ai.unseen(hand);

  assert.equal(pool.length,50);

  assert.ok(
    !pool.some(
      c=>c.r===14&&['s','h'].includes(c.s)
    )
  );
});

test('AI: карманные тузы сильнее 7-2',()=>{

  const aces=ai.preflop(cards('14s 14h'));

  const weak=ai.preflop(cards('7s 2h'));

  assert.ok(aces>weak);
});

test('AI: готовый роял-флеш не проигрывает',()=>{

  const result=ai.equity(

    cards('14s 13s'),

    cards('12s 11s 10s 2d 4c'),

    3,

    12
  );

  assert.equal(result,1);
});

test('AI: бесплатный ход без повышения — чек',()=>{

  for(const level of Object.keys(ai.LEVELS)){

    const decision=ai.decision({

      hand:cards('7s 2h'),

      board:[],

      opponents:2,

      stack:1000,

      bet:10,

      price:10,

      minRaise:10,

      pot:30,

      bb:10,

      canRaise:false,

      position:.5,

      level
    });

    assert.equal(decision.type,'check');
  }
});

test('AI: симуляция раздач без потери фишек',()=>{

  for(let iteration=0;iteration<8;iteration++){

    const r={

      settings:{
        sb:5,
        bb:10,
        ante:0
      },

      handNo:0,

      button:-1,

      players:Array.from({length:4},(_,i)=>({

        id:String(i),

        name:'Bot '+i,

        stack:1000,

        online:true
      }))
    };

    holdem.begin(r);

    for(let turn=0;turn<150&&r.phase==='playing';turn++){

      const p=r.players[r.turn];

      const opponents=r.players.filter(
        x=>x!==p&&!x.fold
      ).length;

      const canRaise=r.players.some(
        x=>x!==p&&!x.fold&&x.stack>0
      )&&p.bet+p.stack>r.price&&(
        p.actedAt===null||
        r.price-p.actedAt>=r.minRaise
      );

      const move=ai.decision({

        level:'easy',

        hand:p.cards,

        board:r.board,

        opponents,

        stack:p.stack,

        bet:p.bet,

        price:r.price,

        minRaise:r.minRaise,

        pot:r.players.reduce(
          (sum,x)=>sum+x.total,0
        ),

        bb:r.settings.bb,

        canRaise,

        position:.5
      });

      holdem.action(r,p.id,move);
    }

    assert.equal(r.phase,'result');

    assert.equal(
      r.players.reduce((sum,p)=>sum+p.stack,0),
      4000
    );

    assert.ok(
      r.players.every(p=>p.stack>=0)
    );
  }
});
