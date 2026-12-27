'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const bj=require('../src/blackjack');
const {classify}=require('../src/statistics');
const cards=(...ranks)=>ranks.map(r=>({r,s:'s'}));
function room(n=1,variant='dealer'){
  const players=Array.from({length:n},(_,i)=>({id:String(i),name:'P'+i,online:true,stack:100}));
  const r={settings:{game:'blackjack',variant,minBet:10},players,startBalances:Object.fromEntries(players.map(p=>[p.id,100])),moves24:[],handNo:0,button:-1};
  bj.begin(r);return r;
}
function act(r,type,amount=10){bj.action(r,r.players[r.turn].id,{type,amount})}
function fixture(ranks,up=[10,7]){
  const r=room();
  r.street=1;r.dealer=cards(...up);
  Object.assign(r.players[0],{stack:90,total:10,hands:[{cards:cards(...ranks),bet:10}]});
  return r;
}
test('Blackjack · soft aces, hidden card, natural 3:2, ties and busts',()=>{
  assert.equal(bj.points(cards(14,14,9,10)).value,21);
  const r=fixture([14,13]);
  assert.equal(bj.view(r,'0').dealer.length,1);
  act(r,'stand');
  assert.equal(r.players[0].stack,115);
  assert.equal(bj.view(r,'0').dealer.length,2);
  const tie=fixture([10,7],[14,6]);act(tie,'stand');assert.equal(tie.players[0].stack,100);
  const bust=fixture([10,9],[10,6]);bust.deck=cards(10,10);act(bust,'hit');assert.equal(bust.players[0].stack,90);
});
test('Blackjack · double, split, one card per split ace, statistics',()=>{
  let r=fixture([5,6]);r.deck=cards(10);act(r,'double');assert.equal(r.players[0].stack,120);
  r=fixture([14,14]);r.deck=cards(10,10);act(r,'split');
  assert.equal(r.phase,'result');assert.equal(r.players[0].stack,120);
  assert.equal(classify('blackjack',{results:r.players,seat:0}),'11');
  r=fixture([8,8]);r.deck=cards(10,10);act(r,'split');act(r,'stand');
  assert.equal(r.players[0].index,1);act(r,'stand');assert.equal(r.players[0].stack,120);
});
test('Blackjack · invalid bets and skipped duel refund',()=>{
  const r=room(2,'duel');
  for(const n of [0,-5,9,11,10.5,Infinity])assert.throws(()=>act(r,'bet',n));
  assert.throws(()=>bj.action(r,'1',{type:'bet',amount:10}));
  act(r,'bet');bj.automatic(r);
  assert.equal(r.result.cancelled,true);assert.equal(r.players[0].stack,100);
});
test('Blackjack · private duel, equal winners share the pot',()=>{
  const r=room(3,'duel');r.deck=cards(9,9,9,9,9,9);
  for(let i=0;i<3;i++)act(r,'bet');
  assert.equal(bj.view(r,'1').players[0].hands[0].cards.length,0);
  assert.throws(()=>act(r,'double'));
  r.players[2].hands[0].cards=cards(10,7);
  for(let i=0;i<3;i++)act(r,'stand');
  assert.deepEqual(r.players.map(p=>p.stack),[105,105,90]);
});
test('Blackjack · 200 rounds, dealer and player tables, all bot levels',()=>{
  for(const mode of ['dealer','duel'])for(let i=0;i<100;i++){
    const r=room(6,mode);
    r.players.forEach((p,j)=>{p.bot23=j>0;p.level23=['easy','normal','hard','expert'][j%4]});
    let n=0;
    while(r.phase==='playing'&&n++<100)bj.bot(r);
    assert.equal(r.phase,'result');
    assert.equal(r.result.winners.length,6);
    assert.ok(r.players.every(p=>p.stack>=0));
    if(mode==='duel')assert.equal(r.players.reduce((s,p)=>s+p.stack,0),600);
    else assert.ok(bj.points(r.dealer).value>=17);
  }
});

test('First round offers hit even on 20, including when all chips were bet',()=>{
  for(const mode of ['dealer','duel']){
    const r=room(mode==='dealer'?1:2,mode);
    r.deck=Array.from({length:20},()=>({r:10,s:'h'}));
    act(r,'bet',mode==='dealer'?100:10);
    if(mode==='duel')act(r,'bet');
    assert.equal(r.phase,'playing');
    assert.equal(r.turn,0);
    assert.equal(bj.view(r,'0').players[0].hands[0].value,20);
    act(r,'hit');
    assert.equal(r.players[0].hands[0].cards.length,3);
  }
});
test('Repeated hit on first hand until 21 and explicit timeout reason',()=>{
  const r=room();
  r.deck=Array.from({length:20},()=>({r:7,s:'c'}));
  act(r,'bet');act(r,'hit');
  assert.equal(r.phase,'result');
  assert.equal(r.players[0].hands[0].cards.length,3);
  const a=fixture([9,7]);bj.automatic(a);
  assert.match(a.result.winners[0].label,/таймеру/);
});
test('Dealer natural is reported separately from an ordinary 21',t=>{
  for(const ranks of [[14,10],[7,7,7]]){
    const r=fixture([9,7],ranks);
    act(r,'stand');
    assert.equal(r.result.dealerNatural,ranks.length===2);
  }
});
