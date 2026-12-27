'use strict';
const {best,evaluate,compare}=require('./cards');

const names=['Старшая карта','Пара','Две пары','Тройка','Стрит','Флеш',
  'Фулл-хаус','Каре','Стрит-флеш','Роял-флеш'];
function rank(v){
  return v[0]===8&&v[1]===14?'9':String(v[0]);
}

// One digit per valid line, in top/middle/bottom order for OFC.
function classify(game,hand){
  const me=hand.results[hand.seat];
  if(game==='blackjack')return me.hands.map(h=>{
    const v=require('./blackjack').points(h.cards).value;
    return v>21?'6':v<17?'7':v===21&&!h.split&&h.cards.length===2?'0':String(22-v);
  }).join('');
  if(game==='holdem'){
    if(me.fold) return 'F';
    if(hand.board.length<3) return '-';
    return rank(best([...hand.cards,...hand.board]));
  }
  const {top,middle,bottom}=me.board;
  const lines=[top,middle,bottom].map(evaluate);
  if(compare(lines[2],lines[1])<0||compare(lines[1],lines[0])<0) return 'X';
  return lines.map(rank).join('');
}

// Only the player's summary columns are scanned. Full cards stay in paginated history.
function statsQuery(postgres){
  const table=postgres?'ananas_hands':'hands';
  const player=postgres?'$1':'?';
  const counts=names.flatMap((_,i)=>[1,2,3].map(line=>
    `sum(case when substr(ranks,${line},1)='${i}' then 1 else 0 end) as c${line}_${i}`));
  return `WITH runs AS (
    SELECT game,room,delta,ranks,seq,
      sum(case when delta<=0 then 1 else 0 end) over(partition by game order by seq) as grp
    FROM ${table} WHERE player=${player} AND game<>'slots' AND ranks<>'!'
  ), scores AS (
    SELECT *,sum(case when delta>0 then 1 else 0 end) over(partition by game,grp) as streak
    FROM runs
  )
  SELECT game,count(*) hands,count(distinct room) rooms,
    sum(case when delta>0 then 1 else 0 end) wins,
    sum(case when delta<0 then 1 else 0 end) losses,
    sum(case when ranks='F' then 1 else 0 end) folds,
    sum(case when ranks='X' then 1 else 0 end) fouls,
    sum(delta) total,max(delta) best,max(streak) streak,
    ${counts.join(',\n    ')}
  FROM scores GROUP BY game ORDER BY game`;
}

function summary(row){
  const {game,hands,rooms,wins,losses,folds,fouls,total,best,streak}=row;
  const labels=game==='blackjack'?['Блэкджек','21','20','19','18','17','Перебор','До 17']:names;
  const combos=labels.map((name,i)=>{
    const lines=[1,2,3].map(n=>Number(row['c'+n+'_'+i]));
    return {name,lines,count:lines[0]+lines[1]+lines[2]};
  });
  return {game,hands,rooms,wins,losses,folds,fouls,total,best,streak,
    draws:hands-wins-losses,winRate:Math.round(1000*wins/hands)/10,combos};
}

module.exports={classify,statsQuery,summary};
