'use strict';
const {randomInt}=require('node:crypto');
// 10 000 equally likely tickets. Multipliers include the stake.
// Index zero is reserved for historical pair wins.
const pay=[0,6,10,16,30,75,100];
const weights=[0,600,245,110,38,6,1];
function draw(ticket=randomInt(10000)){
  let index=-1;
  for(let i=0;i<weights.length;i++){
    if(ticket<weights[i]){index=i;break}
    ticket-=weights[i];
  }
  let reels;
  if(index>0)reels=Array(3).fill(index-1);
  else{
    // Sample all non-winning triples without bias, including unmatched pairs.
    do{reels=[randomInt(6),randomInt(6),randomInt(6)]}
    while(reels[0]===reels[1]&&reels[1]===reels[2]);
  }
  return {index,reels,multiplier:pay[index]||0};
}
function summary(rows){
  const modes=[0,1].map(()=>({counts:Array(7).fill(0),spins:0,net:0}));
  for(const row of rows){
    const mode=modes[Number(row.wallet)];
    if(row.ranks!=='-')mode.counts[Number(row.ranks)]=Number(row.n);
    mode.spins+=Number(row.n);
    mode.net+=Number(row.net);
  }
  return modes;
}
function ledger(pg){
  const prefix=pg?'ananas_':'',player=pg?'$1':'?',offset=pg?'$2':'?';
  const stamp=pg?"(details::jsonb->>'at')::bigint":"json_extract(details,'$.at')";
  return `SELECT * FROM (
    SELECT at,amount*direction AS delta,'admin' AS game,ref AS keyid,NULL AS details FROM ${prefix}credits WHERE player=${player}
    UNION ALL SELECT ${stamp},coalesce(chips,delta),game,CAST(seq AS text),details
    FROM ${prefix}hands WHERE player=${player} AND wallet=1
  ) entries ORDER BY at DESC,keyid DESC LIMIT 21 OFFSET ${offset}`;
}
function history(rows){
  return {more:rows.length>20,items:rows.slice(0,20).map(row=>{
    const d=JSON.parse(row.details||'{}');
    return {game:row.game,delta:Number(row.delta),at:Number(row.at),title:d.title,code:d.code,bet:d.bet??d.results?.[d.seat]?.paid,payout:d.payout,variant:d.variant};
  })};
}
module.exports={draw,summary,ledger,history,pay};
