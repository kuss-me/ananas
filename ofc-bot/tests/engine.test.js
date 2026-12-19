'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');

const {deck,best,evaluate,compare}=require('../src/cards');
const holdem=require('../src/holdem');
const pineapple=require('../src/pineapple');

function cards(str) {
  return str.split(' ').map(x=>({
    r:Number(x.slice(0,-1)),
    s:x.slice(-1)
  }));
}

test('Колода содержит 52 разные карты',()=>{
  const d=deck();

  assert.equal(d.length,52);
  assert.equal(new Set(d.map(x=>x.r+x.s)).size,52);
});

test('Роял-флеш',()=>{
  assert.deepEqual(
    best(cards('14s 13s 12s 11s 10s 2h 3c')),
    [8,14]
  );
});

test('Младший стрит с тузом',()=>{
  assert.deepEqual(
    evaluate(cards('14s 2h 3d 4c 5s')),
    [4,5]
  );
});

test('Фулл-хаус сильнее флеша',()=>{
  const a=evaluate(cards('10s 10c 10h 4c 4s'));
  const b=evaluate(cards('14d 12d 9d 6d 2d'));

  assert.ok(compare(a,b)>0);
});

function room(n) {
  return {
    settings:{
      sb:5,bb:10,ante:0,royalties:true
    },
    button:-1,
    handNo:0,
    players:Array.from({length:n},(_,i)=>({
      id:String(i),
      name:'Player '+i,
      online:true,
      stack:1000,
      score:0
    }))
  };
}

test('Холдем: фолд сохраняет общее количество фишек',()=>{
  const r=room(2);

  holdem.begin(r);

  holdem.action(r,r.players[r.turn].id,{type:'fold'});

  assert.equal(r.phase,'result');
  assert.equal(r.players.reduce((s,p)=>s+p.stack,0),2000);
});

test('Холдем: полная раздача десяти игроков',()=>{
  const r=room(10);
  holdem.begin(r);

  for(let i=0;i<100&&r.phase==='playing';i++) {
    const p=r.players[r.turn];

    holdem.action(r,p.id,{
      type:p.bet<r.price?'call':'check'
    });
  }

  assert.equal(r.phase,'result');
  assert.equal(r.board.length,5);
  assert.equal(r.players.reduce((s,p)=>s+p.stack,0),10000);
});

test('Холдем: побочный банк',()=>{
  const r=room(3);

  r.button=0;
  r.board=cards('2s 5h 8d 9c 11s');

  const holes=['14s 14h','13s 13h','12s 12h'];

  r.players.forEach((p,i)=>{
    p.cards=cards(holes[i]);
    p.stack=0;
    p.total=[100,200,200][i];
    p.fold=false;
  });

  holdem.showdown(r);

  assert.deepEqual(r.players.map(p=>p.stack),[300,200,0]);
});

test('Соперник не видит чужие закрытые карты',()=>{
  const r=room(2);
  holdem.begin(r);

  const v=holdem.view(r,'0');

  assert.equal(v.players[0].cards.length,2);
  assert.equal(v.players[1].cards.length,0);
});

test('Ананас: три игрока заканчивают полную раздачу',()=>{
  const r=room(3);

  pineapple.begin(r);

  for(let i=0;i<20&&r.phase==='playing';i++)
    pineapple.automatic(r);

  assert.equal(r.phase,'result');

  for(const p of r.players) {
    assert.equal(p.board.top.length,3);
    assert.equal(p.board.middle.length,5);
    assert.equal(p.board.bottom.length,5);
  }

  assert.equal(r.players.reduce((s,p)=>s+p.score,0),0);
});
