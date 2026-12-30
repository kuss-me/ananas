'use strict';
const {classify,statsQuery}=require('./statistics');
const slots=require('./slots');
const {Pool}=require('pg');
const {archive,formatProfile,decodeRoom}=require('./store');

async function openPostgres(connection){
  const url=new URL(connection);
  if(!['postgres:','postgresql:'].includes(url.protocol)) throw Error('DATABASE_URL');
  const local=['localhost','127.0.0.1'].includes(url.hostname);
  const pool=new Pool({
    host:url.hostname, port:Number(url.port||5432),
    database:decodeURIComponent(url.pathname.slice(1)),
    user:decodeURIComponent(url.username),password:decodeURIComponent(url.password),
    ssl:local?false:{rejectUnauthorized:true},
    enableChannelBinding:true,
    max:2,connectionTimeoutMillis:15000,idleTimeoutMillis:20000,query_timeout:25000
  });
  pool.on('error',()=>console.error('PostgreSQL: соединение с базой прервано'));
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ananas_profiles(
      id text PRIMARY KEY, name text NOT NULL, photo text NOT NULL, joined bigint NOT NULL);
    ALTER TABLE ananas_profiles ADD COLUMN IF NOT EXISTS rating integer NOT NULL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS ananas_credits(
      ref text PRIMARY KEY,admin text NOT NULL,player text NOT NULL,
      amount bigint NOT NULL CHECK(amount>0),at bigint NOT NULL);
    ALTER TABLE ananas_credits ADD COLUMN IF NOT EXISTS direction integer NOT NULL DEFAULT 1 CHECK(direction IN (-1,1));
    ALTER TABLE IF EXISTS ananas_hands ADD COLUMN IF NOT EXISTS wallet integer NOT NULL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS ananas_rooms(code text PRIMARY KEY, snapshot text NOT NULL);
    CREATE TABLE IF NOT EXISTS ananas_hands(
      seq bigserial PRIMARY KEY, room text NOT NULL, num integer NOT NULL,
      player text NOT NULL, game text NOT NULL, delta bigint NOT NULL,
      details text NOT NULL,wallet integer NOT NULL DEFAULT 0, UNIQUE(room,num,player));
    ALTER TABLE ananas_hands ADD COLUMN IF NOT EXISTS chips bigint;
    ALTER TABLE ananas_hands ADD COLUMN IF NOT EXISTS ranks text;
    CREATE INDEX IF NOT EXISTS ananas_recent ON ananas_hands(player,seq DESC);
    CREATE TABLE IF NOT EXISTS ananas_writer(id int PRIMARY KEY, generation bigint NOT NULL);
  `);
  // Backfill older 2.4 hands in bounded, restartable batches.
  for(;;){
    const {rows}=await pool.query('SELECT seq,game,details FROM ananas_hands WHERE ranks IS NULL LIMIT 250');
    if(!rows.length) break;
    const ranks=rows.map(r=>({seq:r.seq,ranks:classify(r.game,JSON.parse(r.details))}));
    await pool.query(`UPDATE ananas_hands h SET ranks=b.ranks
      FROM jsonb_to_recordset($1::jsonb) AS b(seq bigint,ranks text)
      WHERE h.seq=b.seq AND h.ranks IS NULL`,[JSON.stringify(ranks)]);
  }
  // During a rolling deploy the previous process must not overwrite newer rooms.
  const owner=await pool.query(`INSERT INTO ananas_writer VALUES(1,1)
    ON CONFLICT(id) DO UPDATE SET generation=ananas_writer.generation+1
    RETURNING generation`);
  const generation=owner.rows[0].generation;
  const guard='SELECT id FROM ananas_writer WHERE id=1 AND generation=$1 FOR SHARE';
  let tail=Promise.resolve();
  function queue(sql,params){
    tail=tail.then(async()=>{
      const result=await pool.query(sql,params);
      if(!result.rowCount) throw Error('writer changed');
      return result.rows[0];
    });
    tail.catch(()=>{
      console.error('PostgreSQL: сохранение не подтверждено или сервер заменён. Остановка.');
      process.exit(1);
    });
    return tail;
  }
  return {
    flush:()=>tail,
    async restore(){
      const {rows}=await pool.query('SELECT snapshot FROM ananas_rooms');
      return rows.map(decodeRoom);
    },
    async balances(){
      return (await pool.query(`SELECT player,sum(amount)::float8 balance FROM (
        SELECT player,amount*direction amount FROM ananas_credits UNION ALL
        SELECT player,coalesce(chips,delta) FROM ananas_hands WHERE wallet=1
      ) ledger GROUP BY player`)).rows;
    },
    async ledger(id,offset){
      await tail;
      return slots.history((await pool.query(slots.ledger(true),[id,offset])).rows);
    },
    async slotStats(id){
      await tail;
      const rows=(await pool.query("SELECT wallet,ranks,count(*) n,sum(delta) net FROM ananas_hands WHERE game='slots' AND player=$1 GROUP BY wallet,ranks",[id])).rows;
      const last=(await pool.query("SELECT details FROM ananas_hands WHERE game='slots' AND player=$1 AND wallet=0 ORDER BY seq DESC LIMIT 1",[id])).rows[0];
      return {modes:slots.summary(rows),demo:last?JSON.parse(last.details).after:1000};
    },
    async spin(id,ref,d){
      await tail;
      return (await pool.query(`INSERT INTO ananas_hands(room,num,player,game,delta,details,ranks,wallet,chips)
        SELECT $2,1,$3,'slots',$4::bigint,$5,$6,$7::integer,$8::bigint FROM (${guard}) g
        ON CONFLICT(room,num,player) DO NOTHING`,[generation,'spin:'+ref,id,d.delta,JSON.stringify(d),d.index<0?'-':String(d.index),Number(d.wallet),d.wallet?d.delta:null])).rowCount;
    },
    async resetRating(id,expected){
      await tail;
      const result=await pool.query(`UPDATE ananas_profiles SET rating=0
        WHERE id=$2 AND rating=$3 AND EXISTS(${guard})`,[generation,id,expected]);
      return result.rowCount;
    },
    async search(q,offset=0,ids=null){
      await tail;
      const {rows}=await pool.query(`SELECT id,name,rating,joined::float8 FROM ananas_profiles
        WHERE (strpos(id,$1)>0 OR strpos(lower(name),lower($1))>0)
        AND ($2::text[] IS NULL OR id=ANY($2::text[]))
        ORDER BY (id=$1) DESC,joined DESC,id LIMIT 21 OFFSET $3`,[q,ids,offset]);
      const total=Number((await pool.query('SELECT count(*) n FROM ananas_profiles')).rows[0].n);
      return {players:rows,total};
    },
    async adjust(ref,admin,id,amount,direction){
      await tail;
      const result=await pool.query(`INSERT INTO ananas_credits(ref,admin,player,amount,at,direction)
        SELECT $2,$3,p.id,$4::bigint,$5::bigint,$7::integer FROM ananas_profiles p
        CROSS JOIN (${guard}) g WHERE p.id=$6 ON CONFLICT(ref) DO NOTHING`,
        [generation,ref,admin,amount,Date.now(),id,direction]);
      return result.rowCount;
    },
    identify(u){
      return queue(`WITH saved AS (INSERT INTO ananas_profiles(id,name,photo,joined) SELECT $2,$3,$4,$5::bigint FROM (${guard}) g
        ON CONFLICT(id) DO UPDATE SET name=excluded.name,photo=excluded.photo RETURNING id)
        SELECT NOT EXISTS(SELECT 1 FROM ananas_profiles WHERE id=$2) AS fresh FROM saved`,
        [generation,u.id,u.name,u.photo,Date.now()]).then(row=>row.fresh);
    },
    persist(r){
      const {timer,botTimer23,requests,...data}=r;
      const hands=[];
      if(r.phase==='result'&&r.archived!==r.handNo){
        archive(r,{run(room,num,player,game,delta,details,ranks,wallet,chips,rating){
          hands.push({room,num,player,game,delta,details,ranks,wallet,chips,rating});
        }});
        data.archived=r.archived=r.handNo;
      }
      const snapshot=JSON.stringify({...data,requests:[...requests]});
      // One atomic statement for room state and all private history records.
      queue(`WITH writer AS (${guard}), entries AS (
        SELECT * FROM jsonb_to_recordset($4::jsonb) AS h(room text,num integer,player text,
          game text,delta bigint,details text,ranks text,wallet integer,chips bigint,rating integer)
      ), history AS (
        INSERT INTO ananas_hands(room,num,player,game,delta,details,ranks,wallet,chips)
        SELECT room,num,player,game,delta,details,ranks,wallet,chips FROM writer CROSS JOIN entries
        ON CONFLICT(room,num,player) DO NOTHING RETURNING player
      ), updated AS (
        UPDATE ananas_profiles p SET rating=greatest(0,p.rating+e.rating)
        FROM entries e JOIN history h ON h.player=e.player WHERE p.id=e.player AND e.rating<>0
      )
        INSERT INTO ananas_rooms(code,snapshot) SELECT $2,$3 FROM writer
        ON CONFLICT(code) DO UPDATE SET snapshot=excluded.snapshot`,
        [generation,r.code,snapshot,JSON.stringify(hands)]);
    },
    remove(code){
      queue(`WITH writer AS (${guard}), removed AS (
        DELETE FROM ananas_rooms WHERE code=$2 AND EXISTS(SELECT FROM writer))
        SELECT id FROM writer`,[generation,code]);
    },
    async profile(id,before){
      await tail;
      const {rows:[row]}=await pool.query(`SELECT id,name,photo,rating,joined::float8,
        (SELECT json_agg(s) FROM (
          ${statsQuery(true)}) s) stats,
        (SELECT json_agg(h ORDER BY h.seq DESC) FROM (
          SELECT seq,num,game,delta,details FROM ananas_hands WHERE player=$1
          AND ranks<>'!' AND game<>'slots' AND seq<$2 ORDER BY seq DESC LIMIT 11) h) history
        FROM ananas_profiles WHERE id=$1`,
        [id,Number.isSafeInteger(before)?before:Number.MAX_SAFE_INTEGER]);
      const {stats,history,...user}=row;
      return formatProfile(user,stats||[],history||[]);
    },
    async close(){await tail;await pool.end()}
  };
}
module.exports={openPostgres};
