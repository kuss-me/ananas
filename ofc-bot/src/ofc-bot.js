'use strict';
const {evaluate,compare}=require('./cards');
const lines=['top','middle','bottom'];
const capacity=[3,5,5];

// Only public placements and this seat's current cards are needed.
function choose(board,cards,level,royalties){
  const rows=lines.map(k=>board[k].slice());
  const take=cards.length===5?5:2;
  const moves=[],options=[];
  function search(i){
    if(moves.length===take){
      const value=score(rows,level,royalties);
      options.push({value,moves:moves.slice()});
      return;
    }
    if(i===cards.length)return;
    if(cards.length-i>take-moves.length)search(i+1);
    rows.forEach((row,n)=>{
      if(row.length>=capacity[n])return;
      row.push(cards[i]);
      moves.push({i,line:lines[n]});
      search(i+1);
      row.pop();
      moves.pop();
    });
  }
  search(0);
  options.sort((a,b)=>b.value-a.value);
  const width={easy:12,normal:4,hard:2,expert:1}[level]||1;
  const near=options.filter(o=>o.value>=options[0].value-(level==='easy'?100:20));
  return near[Math.floor(Math.random()*Math.min(width,near.length))].moves;
}

function score(rows,level,royalties){
  const complete=rows.map((row,i)=>row.length===capacity[i]?evaluate(row):null);
  const careful=level==='hard'||level==='expert';
  let score=0;
  for(let i=0;i<3;i++){
    const row=rows[i],v=complete[i];
    const ranks=row.map(c=>c.r);
    const groups=ranks.map(r=>ranks.filter(n=>n===r).length);
    const matches=groups.reduce((a,n)=>a+n-1,0)/2;
    score+=matches*[6,12,16][i]+ranks.reduce((a,r)=>a+r,0)*[0.06,0.22,0.37][i];
    if(v){
      score+=v[0]*[8,14,18][i]+v[1]*0.1;
      if(royalties&&i===0&&v[0]===1&&v[1]>=6)score+=v[1]-5;
      for(let j=0;j<i;j++){
        if(complete[j]&&compare(complete[j],v)>0)score-=10000;
      }
    }else if(careful&&i>0&&row.length>=2){
      if(row.every(c=>c.s===row[0].s))score+=row.length**2*1.35;
      if(!matches&&Math.max(...ranks)-Math.min(...ranks)<=4)score+=row.length**2*0.55;
    }
    if(careful&&i>0&&v){
      const above=rows[i-1].map(c=>c.r);
      if(!complete[i-1]&&v[0]===0&&new Set(above).size<above.length)score-=1000;
    }
  }
  return score;
}

module.exports={choose};
