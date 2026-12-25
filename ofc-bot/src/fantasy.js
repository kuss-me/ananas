'use strict';
const {evaluate,compare}=require('./cards');
const {royalties}=require('./pineapple');

// Cache each combination once. A bit represents a card index, not its rank.
function arrange(cards,paid){
  function combinations(n){
    const list=[],row=[];
    function pick(i,mask){
      if(row.length===n){
        list.push({mask,v:evaluate(row)});
        return;
      }
      for(let j=i;j<=cards.length-n+row.length;j++){
        row.push(cards[j]);
        pick(j+1,mask|(1<<j));
        row.pop();
      }
    }
    pick(0,0);
    return list.sort((a,b)=>compare(b.v,a.v));
  }
  const five=combinations(5),three=combinations(3);
  let best=-Infinity,chosen;
  // Limit work on the server while exploring several different back hands.
  for(let i=0;i<five.length&&(i<80||!chosen);i++){
    const back=five[i];
    let count=0;
    for(let j=i+1;j<five.length;j++){
      const mid=five[j];
      if(mid.mask&back.mask)continue;
      if(chosen&&++count>32)break;
      const used=back.mask|mid.mask;
      const top=three.find(t=>!(t.mask&used)&&compare(mid.v,t.v)>=0);
      if(!top)continue;
      const values=[top.v,mid.v,back.v];
      const score=(paid?royalties(values):0)+(top.v[0]===3||back.v[0]>=7?12:0)
        +values.reduce((sum,v)=>sum+v[0]*0.55+v[1]/60,0);
      if(score>best){
        best=score;
        chosen={top:top.mask,middle:mid.mask,bottom:back.mask};
      }
    }
  }
  const moves=[];
  for(const [line,mask] of Object.entries(chosen)){
    cards.forEach((c,i)=>{if(mask&(1<<i))moves.push({line,i})});
  }
  return moves;
}
module.exports={arrange};
