'use strict';
const {DatabaseSync}=require('node:sqlite');
const {mkdirSync}=require('node:fs');
const path=require('node:path');

function openStore(file){
  mkdirSync(path.dirname(file),{recursive:true});
  const db=new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS profiles(
      id TEXT PRIMARY KEY, name TEXT, photo TEXT, joined INTEGER
    );
    CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, snapshot TEXT);
    CREATE TABLE IF NOT EXISTS hands(
      seq INTEGER PRIMARY KEY, room TEXT, num INTEGER, player TEXT,
      game TEXT, delta INTEGER, details TEXT, UNIQUE(room,num,player)
    );
    CREATE INDEX IF NOT EXISTS recent ON hands(player,seq DESC);
  `);
  const upsert=db.prepare(`INSERT INTO profiles VALUES(?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,photo=excluded.photo`);
  const save=db.prepare('INSERT OR REPLACE INTO rooms VALUES(?,?)');
  const insert=db.prepare('INSERT OR IGNORE INTO hands(room,num,player,game,delta,details) VALUES(?,?,?,?,?,?)');

  function archive(r){
    const game=r.settings.game;
    const hold=game==='holdem';
    const at=Date.now();
    const participants=r.players.filter(p=>!hold||p.cards.length);
    const results=participants.map(p=>({
      name:p.name,
      delta:hold?p.stack-r.startBalances[p.id]:p.score-r.startBalances[p.id],
      ...(hold?{fold:p.fold,paid:p.total}:{board:p.board})
    }));
    for(const [i,p] of participants.entries()){
      if(p.bot23) continue;
      const details={at,title:r.settings.title,code:r.code,results,
        winners:r.result.winners,board:r.board||[],cards:p.cards,
        moves:r.moves24,seat:i};
      insert.run(r.uid,r.handNo,p.id,game,results[i].delta,JSON.stringify(details));
    }
  }

  return {
    identify(u){upsert.run(u.id,u.name,u.photo,Date.now())},
    profile(id,before){
      const user=db.prepare('SELECT * FROM profiles WHERE id=?').get(id);
      const stats=db.prepare(`SELECT game,count(*) hands,sum(delta>0) wins,
        sum(delta) total,max(delta) best FROM hands WHERE player=? GROUP BY game`).all(id);
      const history=db.prepare(`SELECT seq,num,game,delta,details FROM hands
        WHERE player=? AND seq<? ORDER BY seq DESC LIMIT 11`)
        .all(id,Number.isSafeInteger(before)?before:Number.MAX_SAFE_INTEGER);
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
    },
    persist(r){
      const {timer,botTimer23,requests,...data}=r;
      const finished=r.phase==='result'&&r.archived!==r.handNo;
      if(finished) data.archived=r.handNo;
      const snapshot=JSON.stringify({...data,requests:[...requests]});
      db.exec('BEGIN IMMEDIATE');
      try{
        if(finished) archive(r);
        save.run(r.code,snapshot);
        db.exec('COMMIT');
        if(finished) r.archived=r.handNo;
      }catch(error){
        db.exec('ROLLBACK');
        throw error;
      }
    },
    restore(){
      return db.prepare('SELECT snapshot FROM rooms').all().map(row=>{
        const r=JSON.parse(row.snapshot);
        r.requests=new Map(r.requests);
        for(const p of r.players) p.online=!!p.bot23;
        return r;
      });
    },
    remove(code){db.prepare('DELETE FROM rooms WHERE code=?').run(code)},
    close(){db.close()}
  };
}
module.exports={openStore};
