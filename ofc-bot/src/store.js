'use strict';

const {classify,statsQuery,summary}=require('./statistics');
const {mkdirSync}=require('node:fs');
const path=require('node:path');

function openStore(file){
  const {DatabaseSync}=require("node:sqlite");
  mkdirSync(path.dirname(file),{recursive:true});
  const db=new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS profiles(
      id TEXT PRIMARY KEY, name TEXT, photo TEXT, joined INTEGER
    );
    CREATE TABLE IF NOT EXISTS credits(
      ref TEXT PRIMARY KEY,admin TEXT,player TEXT,amount INTEGER CHECK(amount>0),at INTEGER);
    CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, snapshot TEXT);
    CREATE TABLE IF NOT EXISTS hands(
      seq INTEGER PRIMARY KEY, room TEXT, num INTEGER, player TEXT,
      game TEXT, delta INTEGER, details TEXT, UNIQUE(room,num,player)
    );
    CREATE INDEX IF NOT EXISTS recent ON hands(player,seq DESC);
  `);
  if(!db.prepare('PRAGMA table_info(hands)').all().some(c=>c.name==='ranks'))
    db.exec('ALTER TABLE hands ADD COLUMN ranks TEXT');
  if(!db.prepare('PRAGMA table_info(hands)').all().some(c=>c.name==='wallet'))
    db.exec('ALTER TABLE hands ADD COLUMN wallet INTEGER NOT NULL DEFAULT 0');
  if(!db.prepare('PRAGMA table_info(credits)').all().some(c=>c.name==='direction'))
    db.exec('ALTER TABLE credits ADD COLUMN direction INTEGER NOT NULL DEFAULT 1 CHECK(direction IN (-1,1))');
  if(!db.prepare('PRAGMA table_info(hands)').all().some(c=>c.name==='chips'))
    db.exec('ALTER TABLE hands ADD COLUMN chips INTEGER');
  if(!db.prepare('PRAGMA table_info(profiles)').all().some(c=>c.name==='rating'))
    db.exec('ALTER TABLE profiles ADD COLUMN rating INTEGER NOT NULL DEFAULT 0');
  db.function('foldCase',v=>v.toLowerCase());
  const missing=db.prepare('SELECT seq,game,details FROM hands WHERE ranks IS NULL LIMIT 250');
  const fill=db.prepare('UPDATE hands SET ranks=? WHERE seq=?');
  for(let rows=missing.all();rows.length;rows=missing.all()){
    db.exec('BEGIN IMMEDIATE');
    try{
      for(const row of rows) fill.run(classify(row.game,JSON.parse(row.details)),row.seq);
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error}
  }
  const metrics=db.prepare(statsQuery(false));
  const upsert=db.prepare(`INSERT INTO profiles(id,name,photo,joined) VALUES(?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,photo=excluded.photo`);
  const save=db.prepare('INSERT OR REPLACE INTO rooms VALUES(?,?)');
  const insert=db.prepare('INSERT OR IGNORE INTO hands(room,num,player,game,delta,details,ranks,wallet,chips) VALUES(?,?,?,?,?,?,?,?,?)');

  const changeRating=db.prepare('UPDATE profiles SET rating=max(0,rating+?) WHERE id=?');
  return {
    resetRating(id,expected){
      return db.prepare('UPDATE profiles SET rating=0 WHERE id=? AND rating=?').run(id,expected).changes;
    },
    balances(){
      return db.prepare(`SELECT player,sum(amount) balance FROM (
        SELECT player,amount*direction amount FROM credits UNION ALL SELECT player,coalesce(chips,delta) FROM hands WHERE wallet=1
      ) GROUP BY player`).all();
    },
    search(q){
      return db.prepare(`SELECT id,name,rating FROM profiles WHERE instr(id,?) OR instr(foldCase(name),?)
        ORDER BY (id=?) DESC,joined DESC LIMIT 20`).all(q,q.toLowerCase(),q);
    },
    adjust(ref,admin,id,amount,direction){
      return db.prepare(`INSERT OR IGNORE INTO credits(ref,admin,player,amount,at,direction)
        SELECT ?,?,id,?,?,? FROM profiles WHERE id=?`).run(ref,admin,amount,Date.now(),direction,id).changes;
    },
    identify(u){upsert.run(u.id,u.name,u.photo,Date.now())},
    profile(id,before){
      const user=db.prepare('SELECT * FROM profiles WHERE id=?').get(id);
      const stats=metrics.all(id);
      const history=db.prepare(`SELECT seq,num,game,delta,details FROM hands
        WHERE player=? AND seq<? ORDER BY seq DESC LIMIT 11`)
        .all(id,Number.isSafeInteger(before)?before:Number.MAX_SAFE_INTEGER);
      return formatProfile(user,stats,history);
    },
    persist(r){
      const {timer,botTimer23,requests,...data}=r;
      const finished=r.phase==='result'&&r.archived!==r.handNo;
      if(finished) data.archived=r.handNo;
      const snapshot=JSON.stringify({...data,requests:[...requests]});
      db.exec('BEGIN IMMEDIATE');
      try{
        if(finished) archive(r,{run(...args){
          const rating=args.pop();
          if(insert.run(...args).changes&&rating)changeRating.run(rating,args[2]);
        }});
        save.run(r.code,snapshot);
        db.exec('COMMIT');
        if(finished) r.archived=r.handNo;
      }catch(error){
        db.exec('ROLLBACK');
        throw error;
      }
    },
    restore(){
      return db.prepare('SELECT snapshot FROM rooms').all().map(decodeRoom);
    },
    remove(code){db.prepare('DELETE FROM rooms WHERE code=?').run(code)},
    close(){db.close()}
  };
}
function archive(r,insert){
  const game=r.settings.game;
  const hold=game==='holdem';
  const at=Date.now();
  const participants=r.players.filter(p=>!hold||p.cards.length);
  const rated=participants.length>=2&&participants.every(p=>!p.bot23);
  const results=participants.map((p,i)=>({
    name:p.name,
    delta:hold?p.stack-r.startBalances[p.id]:r.result.winners[i].amount,
    ...(r.settings.wallet?{chips:p.stack-r.startBalances[p.id]}:{}),
    ...(hold?{fold:p.fold,paid:p.total}:{board:p.board})
  }));
  for(const [i,p] of participants.entries()){
    if(p.bot23) continue;
    const rating=rated?(results[i].delta>0?10:results[i].delta<0?-5:0):0;
    const details={at,rated,pointValue:r.settings.pointValue,wallet:!!r.settings.wallet,title:r.settings.title,code:r.code,results,
      winners:r.result.winners,board:r.board||[],cards:p.cards,
      moves:r.moves24,seat:i};
    insert.run(r.uid,r.handNo,p.id,game,results[i].delta,JSON.stringify(details),classify(game,details),Number(details.wallet),results[i].chips??null,rating);
  }
}


function formatProfile(user,stats,history){
  stats=stats.map(summary);
  const more=history.length>10;
  const items=history.slice(0,10).map(({details,...h})=>({...h,...JSON.parse(details)}));
  const count=stats.reduce((n,s)=>n+s.hands,0);
  const badges=[
    ['За столом','Сыграть раздачу',count>0],
    ['В плюсе','Завершить раздачу в плюсе',stats.some(s=>s.wins)],
    ['Две игры','Сыграть в обоих режимах',stats.length===2],
    ['Завсегдатай','Сыграть 25 раздач',count>=25],
    ['Сотня','Сыграть 100 раздач',count>=100]
  ];
  return {user,stats,badges,items,more};
}
function decodeRoom(row){
  const r=JSON.parse(row.snapshot);
  r.requests=new Map(r.requests);
  for(const p of r.players) p.online=!!p.bot23;
  return r;
}
module.exports={openStore,archive,formatProfile,decodeRoom};

