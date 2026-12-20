const test=require('node:test');
const assert=require('node:assert/strict');
const {best,deck}=require('../src/cards');
const {rank,estimate}=require('../public/odds45');
const cards=s=>s.split(' ').map(c=>({s:c.at(-1),r:+c.slice(0,-1)}));
test('5–7 cards match server showdown scores',()=>{
  for(let i=0;i<1200;i++){
    const hand=deck().slice(0,5+i%3);
    assert.deepEqual(rank(hand),best(hand));
  }
});
test('river lock and shared royal flush',()=>{
  const hole=cards('14s 13s');
  assert.deepEqual(estimate({hole,board:cards('12s 11s 10s 3d 2d'),opponents:1}),{win:100,tie:0,outs:null});
  assert.deepEqual(estimate({hole:cards('3c 2c'),board:cards('14s 13s 12s 11s 10s'),opponents:3},100),{win:0,tie:100,outs:null});
});
test('potential outs count draws once, exclude shared pairs',()=>{
  const hole=cards('8s 9s');
  assert.equal(estimate({hole,board:cards('6s 7s 2d'),opponents:2},20).outs,21);
  assert.equal(estimate({hole,board:cards('6h 7c 2d 3h'),opponents:1},20).outs,14);
  assert.equal(estimate({hole,board:[],opponents:1},20).outs,null);
});
