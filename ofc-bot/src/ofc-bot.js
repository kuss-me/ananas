'use strict';
const {evaluate,compare}=require('./cards');
const lines=['top','middle','bottom'];
const capacity=[3,5,5];

// Only public placements and this seat's current cards are needed.
function choose(board,cards,level,royalties){
  if(cards.length>=14)return require('./fantasy').arrange(cards,royalties);
  const rows=lines.map(k=>board[k].slice());
  const take=cards.length===5?5:2;
  const moves=[],options=[];
  const samples=rows.flat().length===9?draws([...rows.flat(),...cards],{easy:6,normal:16,hard:28,expert:40}[level]||16):[];
  function search(i){
    if(moves.length===take){
      // Keep space for later draws and leave the front open.
      if(take===5&&(rows[0].length>1||!rows[1].length||!rows[2].length))return;
      let value=score(rows,level,royalties)+(take===5?opening(rows):0);
      if(samples.length&&value>-1000){
        const safe=samples.filter(draw=>canFinish(rows,draw)).length;
        value+=safe*300/samples.length;
      }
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

// Common random draws let every candidate face the same unknown last street.
function draws(known,n){
  const pool=[];
  for(const s of 'shdc')for(let r=2;r<=14;r++)
    if(!known.some(c=>c.s===s&&c.r===r))pool.push({r,s});
  return Array.from({length:n},()=>{
    for(let i=0;i<3;i++){
      const j=i+Math.floor(Math.random()*(pool.length-i));
      [pool[i],pool[j]]=[pool[j],pool[i]];
    }
    return pool.slice(0,3);
  });
}

function canFinish(rows,draw){
  const empty=[];
  for(let i=0;i<3;i++)for(let n=rows[i].length;n<capacity[i];n++)empty.push(i);
  const [a,b]=empty;
  for(let i=0;i<3;i++)for(let j=0;j<3;j++){
    if(i===j||a===b&&j<i)continue;
    rows[a].push(draw[i]);
    rows[b].push(draw[j]);
    const mid=evaluate(rows[1]);
    const safe=compare(mid,evaluate(rows[0]))>=0&&compare(evaluate(rows[2]),mid)>=0;
    rows[b].pop();
    rows[a].pop();
    if(safe)return true;
  }
  return false;
}

function opening([front,mid,back]){
  let value=0;
  if(front.length)value+=front[0].r>=12?13:-5;
  for(const row of [mid,back]){
    const ranks=row.map(c=>c.r);
    const unique=new Set(ranks).size;
    if(unique<row.length)value+=10;
    if(row.length>=2&&row.every(c=>c.s===row[0].s))value+=row.length*3;
    if(unique===row.length&&Math.max(...ranks)-Math.min(...ranks)<=4)value+=row.length*2;
    if(row.length===4)value-=row.every(c=>c.s===row[0].s)?5:20;
  }
  return value;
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
    if(i===0&&row.length===2&&matches&&ranks[0]>=12)score+=23;
    if(i>0&&row.length>=2&&!v&&row.every(c=>c.s===row[0].s))score+=row.length*2;
    if(v){
      if(i===0&&v[0]===1&&v[1]>=12)score+=24;
      // Avoid locking a weak lower row when the row above can still improve.
      if(i>0&&!complete[i-1]){
        const upper=rows[i-1];
        const paired=upper.some((c,j)=>upper.some((d,k)=>k!==j&&d.r===c.r));
        if(v[0]===0)score-=paired?1500:38;
        if(v[0]===1&&paired&&upper.some(c=>c.r>v[1]&&upper.filter(d=>d.r===c.r).length>=2))score-=130;
      }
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
