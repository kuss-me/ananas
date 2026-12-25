const test=require('node:test');
const assert=require('node:assert/strict');
const e=require('../src/pineapple');
const {choose}=require('../src/ofc-bot');
const {deck}=require('../src/cards');
function room(...sizes){
  return {players:sizes.map((nextFantasy,id)=>({id,nextFantasy,online:true,score:0,stack:1000})),
    settings:{royalties:true,wallet:true,pointValue:2},button:-1,handNo:0};
}
test('every difficulty spreads every opening, including suited and paired hands',()=>{
  const board={top:[],middle:[],bottom:[]};
  for(const level of ['easy','normal','hard','expert']){
    for(let i=0;i<60;i++){
      const cards=i?deck().slice(0,5):[10,11,12,13,14].map(r=>({r,s:'s'}));
      const moves=choose(board,cards,level,true);
      assert.equal(new Set(moves.map(m=>m.i)).size,5);
      assert.ok(moves.some(m=>m.line==='middle')&&moves.some(m=>m.line==='bottom'));
    }
  }
});
test('progressive entry, stay and foul override',()=>{
  for(const r of [11,12,13,14]){
    assert.equal(e.fantasyAward([[1,r],[2,9],[4,10]],0),r===11?0:r+2);
  }
  assert.equal(e.fantasyAward([[3,4],[4,9],[5,11]],0),17);
  assert.equal(e.fantasyAward([[3,4],[4,9],[5,11]],14),14);
  assert.equal(e.fantasyAward([[1,14],[4,9],[7,11]],15),14);
  assert.equal(e.fantasyAward([[1,14],[4,9],[6,11]],15),0);
  assert.equal(e.fantasyAward([[3,4],[2,9],[8,11]],17),0);
});
test('private fantasy survives all streets, then reveals and settles once',()=>{
  for(const sizes of [[14,0],[15,16,0],[17,17,17],[17,0,0]]){
    const r=room(...sizes);
    e.begin(r);
    const first=r.players[r.turn];
    assert.equal(first.cards.length,first.fantasy);
    assert.throws(()=>e.action(r,first.id,{moves:[]}));
    e.automatic(r);
    const other=e.view(r,(first.id+1)%sizes.length).players[first.id];
    assert.deepEqual(other.board,{top:[],middle:[],bottom:[]});
    assert.equal(other.cards.length+other.discards.length,0);
    assert.equal(e.view(r,first.id).players[first.id].board.top.length,3);
    let moves=1;
    while(r.phase==='playing'&&moves<16){e.automatic(r);moves++}
    assert.equal(moves,sizes.reduce((a,v)=>a+(v?1:5),0));
    assert.equal(r.phase,'result');
    assert.equal(r.players.reduce((v,p)=>v+p.stack,0),sizes.length*1000);
    const used=[...r.deck];
    for(const p of r.players){
      used.push(...p.discards,...Object.values(p.board).flat());
      assert.equal(p.discards.length,p.fantasy?p.fantasy-13:4);
      if(p.fantasy)assert.notEqual(r.result.winners[p.id].label,'Фол');
      assert.equal(e.view(r,0).players[p.id].board.top.length,3);
    }
    assert.equal(new Set(used.map(c=>c.r+c.s)).size,52);
    const awards=r.players.map(p=>p.nextFantasy);
    e.begin(r);
    assert.deepEqual(r.players.map(p=>p.fantasy),awards);
  }
});
