'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const {DatabaseSync}=require('node:sqlite');
const {classify}=require('../src/statistics');
const {openStore}=require('../src/store');

const cards=s=>s.split(' ').map(([rank,s])=>({r:'--23456789TJQKA'.indexOf(rank),s}));
function holdem(s,fold=false){
  const c=cards(s);
  return {seat:0,results:[{fold}],cards:c.slice(0,2),board:c.slice(2)};
}
test('Холдем · 10 категорий, фолд, префлоп, лучшая из семи',()=>{
  const examples=['As 2h 4c 7d 9c','As Ah 4c 7d 9c','As Ah 4c 4d 9c',
    'As Ah Ac 7d 9c','As 2h 3c 4d 5c','As 2s 4s 7s 9s','As Ah Ac 7d 7c',
    'As Ah Ac Ad 9c','9s Ts Js Qs Ks','2d 3h As Ks Qs Js Ts'];
  examples.forEach((s,i)=>assert.equal(classify('holdem',holdem(s)),String(i)));
  assert.equal(classify('holdem',holdem(examples[9],true)),'F');
  assert.equal(classify('holdem',holdem('As Ah')),'-');
});
test('Ананас · две одинаковые комбинации в разных линиях, фол',()=>{
  const board={top:cards('2s 2d 3c'),middle:cards('4c 4h 5d 7s 9c'),bottom:cards('As Ks Qs Js Ts')};
  const hand={seat:0,results:[{board}]};
  assert.equal(classify('pineapple',hand),'119');
  [board.bottom,board.middle]=[board.middle,board.bottom];
  assert.equal(classify('pineapple',hand),'X');
});
test('Профиль · обновление старой базы, статистика вне первой страницы, изоляция игроков',t=>{
  const dir=fs.mkdtempSync(join(tmpdir(),'ananas-stats-'));
  const file=join(dir,'old.sqlite');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const db=new DatabaseSync(file);
  db.exec('CREATE TABLE hands(seq INTEGER PRIMARY KEY,room TEXT,num INTEGER,player TEXT,game TEXT,delta INTEGER,details TEXT,UNIQUE(room,num,player))');
  const insert=db.prepare("INSERT INTO hands(room,num,player,game,delta,details) VALUES(?,?,?,'holdem',?,?)");
  const royal=JSON.stringify(holdem('As Ks Qs Js Ts'));
  [1,1,1,0,-1,1,-1,1,1,-1,0,1].forEach((v,i)=>insert.run(i<8?'a':'b',i,'1',v,royal));
  insert.run('a',0,'2',-50,royal);
  db.close();
  for(let i=0;i<2;i++){
    const store=openStore(file);
    try{
      const data=store.profile('1');
      const [s]=data.stats;
      assert.deepEqual([s.rooms,s.hands,s.wins,s.losses,s.draws,s.winRate,s.streak,s.total],[2,12,7,3,2,58.3,3,4]);
      assert.equal(s.combos[9].count,12);
      assert.equal(s.combos[8].count,0);
      assert.equal(data.items.length,10);
      assert.equal(store.profile('1',data.items.at(-1).seq).items.length,2);
      assert.deepEqual(store.profile('3').stats,[]);
    }finally{store.close()}
  }
});

test('Ананас на балансе · цена очка, лимит потери и пропорциональный раздел',()=>{
  const {settle}=require('../src/pineapple');
  assert.deepEqual(settle([8,-8],[200,200],5,0),[40,-40]);
  assert.deepEqual(settle([-6,6],[12,80],5,0),[-12,12]);
  assert.deepEqual(settle([-9,6,3],[10,70,30],4,0),[-10,7,3]);
  assert.deepEqual(settle([-1,-3,4],[1,8,90],4,1),[-1,-8,9]);
  assert.deepEqual(settle([1,1,-2],[12,12,1],1,0),[0,1,-1]);
  assert.deepEqual(settle([0,0],[100,100],10,0),[0,0]);
});

test('Ананас · четыре уровня ботов завершают партии вдвоём и втроём',()=>{
  const {choose}=require('../src/ofc-bot');
  const engine=require('../src/pineapple');
  for(const level of ['easy','normal','hard','expert']){
    for(const n of [2,3]){
      const r={players:Array.from({length:n},(_,i)=>({id:String(i),online:true,score:0})),
        settings:{royalties:true},button:-1,handNo:0};
      engine.begin(r);
      for(let i=0;i<5*n;i++){
        const player=r.players[r.turn];
        const moves=choose(player.board,player.cards,level,true);
        engine.action(r,player.id,{moves});
      }
      assert.equal(r.phase,'result');
      assert.equal(r.players.reduce((sum,p)=>sum+p.score,0),0);
    }
  }
});
