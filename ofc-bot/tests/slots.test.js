const test=require('node:test');
const assert=require('node:assert/strict');
const slots=require('../src/slots');
test('Slots · all 10,000 tickets match displayed combinations and payouts',()=>{
  let wins=0,paid=0,jackpots=0;
  for(let n=0;n<10000;n++){
    const {index,reels,multiplier}=slots.draw(n);
    assert.equal(new Set(reels).size===1,multiplier>0);
    assert.notEqual(index,0);
    assert.equal(multiplier,index<0?0:[0,6,10,16,30,75,100][index]);
    if(index>0)assert.equal(reels[0],index-1);
    if(multiplier)wins++;
    if(index===6)jackpots++;
    paid+=multiplier;
  }
  assert.deepEqual([wins,paid,jackpots],[1000,9500,1]);
});
