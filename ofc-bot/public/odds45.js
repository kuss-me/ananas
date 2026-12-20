const oddsEngine45=(()=>{
'use strict';
// Same lexicographic ranks as src/cards.js, without enumerating 21 subsets per hand.
function rank(cards){
  const count=Array(15).fill(0), suits={s:[],h:[],d:[],c:[]};
  for(const c of cards){count[c.r]++;suits[c.s].push(c.r)}
  function straight(rs){
    const set=new Set(rs);
    if(set.has(14))set.add(1);
    let len=0;
    for(let i=14;i;i--){
      len=set.has(i)?len+1:0;
      if(len===5)return i+4;
    }
  }
  const flush=Object.values(suits).find(rs=>rs.length>=5);
  const sf=flush&&straight(flush);
  if(sf)return [8,sf];
  const all=[],pairs=[],trips=[];
  let quad;
  for(let i=14;i>=2;i--){
    if(count[i])all.push(i);
    if(count[i]>=2)pairs.push(i);
    if(count[i]===3)trips.push(i);
    if(count[i]===4)quad=i;
  }
  if(quad)return [7,quad,all.find(r=>r!==quad)];
  const pair=pairs.find(r=>r!==trips[0]);
  if(trips.length&&pair)return [6,trips[0],pair];
  if(flush)return [5,...flush.sort((a,b)=>b-a).slice(0,5)];
  const high=straight(all);
  if(high)return [4,high];
  if(trips.length)return [3,trips[0],...all.filter(r=>r!==trips[0]).slice(0,2)];
  if(pairs.length>=2)return [2,pairs[0],pairs[1],all.find(r=>r!==pairs[0]&&r!==pairs[1])];
  if(pair)return [1,pair,...all.filter(r=>r!==pair).slice(0,3)];
  return [0,...all.slice(0,5)];
}
function compare(a,b){
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]-b[i];
  return 0;
}
function* batches({hole,board,opponents},samples=6000){
  const known=[...hole,...board],deck=[];
  for(const s of 'shdc')for(let r=2;r<=14;r++)
    if(!known.some(c=>c.s===s&&c.r===r))deck.push({s,r});
  let outs=null;
  if(board.length===3||board.length===4){
    const old=rank(known);
    outs=deck.filter(c=>{
      const next=rank([...known,c]);
      // Exclude board-only pairs and shared draws. Count each unseen card once.
      if(next[0]<=old[0]&&!(next[0]===4&&next[1]>old[1]))return false;
      if(next[0]<=2&&!hole.some(h=>h.r===c.r))return false;
      if(board.length===4&&rank([...board,c])[0]===next[0])return false;
      return true;
    }).length;
  }
  let wins=0,ties=0,total=0;
  const missing=5-board.length;
  function trial(run,start){
    const hero=rank([...hole,...run]);
    let tied=false;
    total++;
    for(let j=0;j<opponents;j++){
      const delta=compare(hero,rank([...run,deck[start++],deck[start++]]));
      if(delta<0)return;
      if(!delta)tied=true;
    }
    if(tied)ties++;else wins++;
  }
  if(!missing&&opponents===1){
    const hero=rank(known);
    for(let i=0;i<deck.length;i++)for(let j=0;j<i;j++){
      const d=compare(hero,rank([...board,deck[i],deck[j]]));
      if(total%64===0)yield;
      total++;if(d>0)wins++;if(!d)ties++;
    }
  }else for(let t=0;t<samples;t++){
    for(let i=0;i<missing+2*opponents;i++){
      const j=i+Math.floor(Math.random()*(deck.length-i));
      [deck[i],deck[j]]=[deck[j],deck[i]];
    }
    if(t%32===0)yield;
    trial([...board,...deck.slice(0,missing)],missing);
  }
  const pct=n=>Math.round(n*1000/total)/10;
  return {win:pct(wins),tie:pct(ties),outs};
}
function estimate(data,count){
  const iter=batches(data,count);
  let result;
  do{result=iter.next()}while(!result.done);
  return result.value;
}
return {rank,estimate,batches};
})();
if(typeof module!=='undefined')module.exports=oddsEngine45;
