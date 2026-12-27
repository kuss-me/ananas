'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {createHmac}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const token='test-only';
function auth(id){
  const params=new URLSearchParams({
    auth_date:String(Math.floor(Date.now()/1000)),
    user:JSON.stringify({id,first_name:'Игрок'})
  });
  const key=createHmac('sha256','WebAppData').update(token).digest();
  const data=[...params].map(pair=>pair.join('=')).join('\n');
  params.set('hash',createHmac('sha256',key).update(data).digest('hex'));
  return params.toString();
}
async function connect(port,id,invalid=false){
  const ws=new WebSocket('ws://127.0.0.1:'+port+'/socket.io/?EIO=4&transport=websocket');
  const pending=new Map();
  let n=0;
  const client={ws,send(event,data={}){
    return new Promise(resolve=>{
      pending.set(++n,resolve);
      ws.send('42'+n+JSON.stringify([event,data]));
    });
  }};
  return new Promise((resolve,reject)=>{
    ws.onerror=e=>reject(e.error||Error(e.message));
    ws.onmessage=({data})=>{
      if(data.startsWith('0')) ws.send('40'+JSON.stringify({initData:invalid?'bad':auth(id)}));
      if(data==='2') ws.send('3');
      if(data.startsWith('44')){ws.close();reject(Error('auth'))}
      if(data.startsWith('42')){
        const [event,value]=JSON.parse(data.slice(2));
        client[event]=value;
        if(event==='hello') resolve(client);
      }
      if(data.startsWith('43')){
        const index=data.indexOf('[');
        const key=Number(data.slice(2,index));
        pending.get(key)(JSON.parse(data.slice(index))[0]);
        pending.delete(key);
      }
    };
  });
}
test('Telegram, invitations, recovery, chat and private history',{timeout:100000},async t=>{
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'ananas-'));
  let proc;
  async function stop(){
    if(proc&&proc.exitCode===null&&!proc.signalCode){
      const ended=once(proc,'exit');
      proc.kill('SIGKILL');
      await ended;
    }
  }
  t.after(async()=>{await stop();fs.rmSync(dir,{recursive:true,force:true})});
  async function start(){
    proc=spawn(process.execPath,['src/server.js'],{windowsHide:true,
      stdio:['ignore','pipe','inherit'],
      env:{...process.env,RENDER:'',ADMIN_TELEGRAM_ID:'1',DATABASE_URL:process.env.ANANAS_TEST_PG==='1'?'postgresql://postgres@127.0.0.1:55439/ananas_test':'',LOCAL_GAME:'0',NODE_ENV:'production',BOT_TOKEN:token,PORT:'0',DB_PATH:path.join(dir,'test.sqlite')}});
    const [line]=await Promise.race([once(proc.stdout,'data'),once(proc,'exit').then(()=>{throw Error('Не удалось запустить тестовый сервер')})]);
    return Number(String(line).trim().split(' ').at(-1));
  }
  let port=await start();
  await assert.rejects(connect(port,1,true),/auth/);
  let a=await connect(port,1),b=await connect(port,2);
  const {code}=await a.send('create',{password:'room',auto:false,timer:60});
  const old=a.state.invitation;
  await a.send('invite:renew');
  const invitation=a.state.invitation;
  assert.notEqual(old,invitation);
  assert.equal((await b.send('join',{code,invitation:old,password:'room'})).ok,false);
  assert.equal((await b.send('join',{code,invitation,password:'room'})).ok,true);
  assert.equal((await b.send('chat',{text:'   '})).ok,false);
  await b.send('chat',{text:'Привет!'});
  await a.send('start');
  await a.send('game:timebank',{code,version:a.state.version});
  assert.equal(a.state.management.bankUsed,true);
  const cards=a.state.players[0].cards;
  const version=a.state.version;
  await stop();
  port=await start();
  a=await connect(port,1);
  b=await connect(port,2);
  await a.send('profile');
  assert.equal(a.state.chat[0].text,'Привет!');
  assert.equal(a.state.management.bankUsed,true);
  assert.deepEqual(a.state.players[0].cards,cards);
  assert.deepEqual(a.state.players[1].cards,[]);
  assert.equal((await a.send('action',{code,version,type:'fold'})).ok,true);
  assert.equal(a.state.phase,'result');
  await a.send('admin:lock',{value:true});
  await a.send('admin:finish');
  const profile=await a.send('profile');
  assert.equal(profile.items.length,1);
  assert.equal(profile.stats[0].folds,1);
  assert.equal(profile.stats[0].winRate,0);
  assert.equal((await b.send('profile')).stats[0].winRate,100);
  assert.equal((await b.send('profile')).user.rating,10);
  assert.equal((await b.send('rating:reset',{id:'2',expected:10})).ok,false);
  assert.equal((await a.send('rating:reset',{id:'2',expected:5})).changed,false);
  assert.equal((await a.send('rating:reset',{id:'2',expected:10})).changed,true);
  const reset=await b.send('profile');
  assert.equal(reset.user.rating,0);
  assert.equal(reset.items.length,1);
  assert.deepEqual(profile.items[0].cards,cards);
  assert.equal(profile.items[0].delta,-5);
  assert.equal(profile.items[0].moves.length,1);
  assert.equal(profile.badges[0][2],true);
  assert.equal((await b.send('profile')).items[0].delta,5);
  const room=await a.send('create',{game:'pineapple',auto:false});
  await b.send('join',{code:room.code});
  await a.send('start');
  for(let i=0;i<10;i++){
    const c=i%2?a:b;
    await c.send('profile');
    const lines=[['bottom','bottom','bottom','bottom','bottom'],['middle','middle'],
      ['middle','middle'],['middle','top'],['top','top']][Math.floor(i/2)];
    const moves=lines.map((line,i)=>({i,line}));
    assert.equal((await c.send('action',{code:room.code,version:c.state.version,moves})).ok,true);
  }
  const both=await a.send('profile');
  assert.equal(both.stats.length,2);
  const ofc=both.stats.find(s=>s.game==='pineapple');
  assert.equal(ofc.combos.reduce((sum,c)=>sum+c.count,0),ofc.fouls?0:3);
  assert.equal(ofc.rooms,1);
  assert.equal(both.badges[2][2],true);
  assert.equal(both.items[0].moves.length,10);
  await stop();
  port=await start();
  a=await connect(port,1);
  const restored=await a.send('profile');
  assert.equal(restored.items.length,2);
  assert.deepEqual(restored.stats,both.stats);
  assert.equal(a.state.phase,'result');
  await a.send('admin:finish');
  b=await connect(port,2);
  assert.equal((await a.send('profile')).admin,true);
  assert.equal((await b.send('profile')).admin,false);
  assert.equal((await b.send('wallet:search')).ok,false);
  assert.equal((await a.send('wallet:search',{q:'2'})).players[0].id,'2');
  const credit={id:'2',amount:1000,ref:crypto.randomUUID()};
  assert.equal((await b.send('wallet:credit',credit)).ok,false);
  assert.equal((await a.send('wallet:credit',{...credit,amount:-5})).ok,false);
  assert.equal((await a.send('wallet:credit',credit)).added,true);
  assert.equal((await a.send('wallet:credit',credit)).added,false);
  assert.equal((await b.send('profile')).wallet.available,1000);
  assert.equal((await a.send('create',{wallet:true})).ok,false);
  await a.send('wallet:credit',{...credit,id:'1',ref:crypto.randomUUID()});
  const w=await a.send('create',{wallet:true,auto:false,stack:600});
  assert.equal(w.ok,true);
  assert.equal((await a.send('bot23:add')).ok,false);
  assert.equal((await a.send('admin:grant',{id:'1',amount:50})).ok,false);
  const quote=await b.send('join',{code:w.code});
  assert.equal(quote.buyIn,600);
  assert.equal((await b.send('profile')).wallet.reserved,0);
  assert.equal((await b.send('join',{code:w.code,acceptTable:quote.table,acceptStack:600})).ok,true);
  await a.send('start');
  assert.equal((await a.send('profile')).wallet.available,400);
  await a.send('action',{code:w.code,version:a.state.version,type:'fold'});
  assert.deepEqual((await a.send('profile')).wallet,{balance:995,available:400,reserved:595});
  await a.send('admin:pause',{value:true});
  await stop();
  port=await start();
  a=await connect(port,1);
  b=await connect(port,2);
  assert.equal((await b.send('profile')).wallet.reserved,605);
  assert.equal((await a.send('wallet:credit',credit)).added,false);
  await a.send('admin:finish');
  assert.equal((await b.send('profile')).wallet.available,1005);
  assert.equal((await a.send('profile')).wallet.available,995);
  const debit={id:'2',amount:105,ref:crypto.randomUUID()};
  assert.equal((await b.send('wallet:debit',debit)).ok,false);
  assert.equal((await a.send('wallet:debit',{...debit,amount:0})).ok,false);
  assert.equal((await a.send('wallet:debit',debit)).balance,900);
  assert.equal((await a.send('wallet:debit',debit)).added,false);
  const make={game:'pineapple',wallet:true,stack:600,auto:false,pointValue:7};
  assert.equal((await a.send('create',{...make,pointValue:0})).ok,false);
  const pine=await a.send('create',make);
  assert.equal(pine.ok,true);
  const offer=await b.send('join',{code:pine.code});
  assert.equal(offer.pointValue,7);
  assert.equal((await b.send('join',{code:pine.code,acceptTable:offer.table,acceptStack:600})).ok,true);
  const adjust=amount=>a.send('wallet:debit',{...debit,amount,ref:crypto.randomUUID()});
  assert.equal((await adjust(301)).ok,false);
  await a.send('start');
  assert.equal((await b.send('profile')).wallet.available,300);
  const attempts=await Promise.all([adjust(200),adjust(200)]);
  assert.equal(attempts.filter(x=>x.ok).length,1);
  assert.equal((await b.send('profile')).wallet.available,100);
  await stop();
  port=await start();
  a=await connect(port,1);
  b=await connect(port,2);
  assert.deepEqual((await b.send('profile')).wallet,{balance:700,reserved:600,available:100});
  for(let i=0;i<10;i++){
    const c=i%2?a:b;
    await c.send('profile');
    const order=['bottom','bottom','bottom','bottom','bottom','middle','middle','middle','middle','middle','top','top','top'];
    const offset=i<2?0:5+2*(Math.floor(i/2)-1);
    const moves=order.slice(offset,offset+(i<2?5:2)).map((line,i)=>({line,i}));
    assert.equal((await c.send('action',{code:pine.code,version:c.state.version,moves})).ok,true);
  }
  const pa=await a.send('profile'),pb=await b.send('profile');
  assert.equal(pa.wallet.balance+pb.wallet.balance,1695);
  assert.equal(pa.items[0].pointValue,7);
  assert.equal(pa.items[0].results[0].chips,pa.wallet.balance-995);
  assert.equal(pa.items[0].delta,a.state.result.winners[0].amount);
  assert.equal(pb.wallet.available,100);
  await a.send('admin:finish');
  await stop();
  port=await start();
  b=await connect(port,2);
  assert.equal((await b.send('profile')).wallet.available,pb.wallet.balance);
  const practice=await b.send('create',{game:'pineapple',max:2,timer:0,auto:false});
  assert.equal((await b.send('bot23:fill',{level:'expert'})).ok,true);
  assert.equal((await b.send('start')).ok,true);
  for(let turn=0;turn<5;turn++){
    const deadline=Date.now()+6500;
    while(b.state.turnId!=='2'&&Date.now()<deadline)await new Promise(r=>setTimeout(r,60));
    assert.equal(b.state.turnId,'2');
    const order=['bottom','bottom','bottom','bottom','bottom','middle','middle','middle','middle','middle','top','top','top'];
    const offset=turn===0?0:5+2*(turn-1);
    const moves=order.slice(offset,offset+(turn===0?5:2)).map((line,i)=>({line,i}));
    assert.equal((await b.send('action',{code:practice.code,version:b.state.version,moves})).ok,true);
  }
  assert.equal(b.state.phase,'result');
  const trained=await b.send('profile');
  assert.equal(trained.user.rating,pb.user.rating);
  assert.equal(trained.wallet.balance,pb.wallet.balance);
  assert.equal(trained.items[0].rated,false);
  await b.send('admin:finish');
  await stop();
  port=await start();
  a=await connect(port,1);b=await connect(port,2);
  for(const variant of ['dealer','duel']){
    const funds=[];for(const c of [a,b])funds.push((await c.send('profile')).wallet.balance);
    const settings={game:'blackjack',variant,stack:100,minBet:10,wallet:true,auto:false,timer:60};
    const created=await a.send('create',settings);
    assert.ok(created.ok);
    assert.equal((await a.send('bot23:add',{level:'easy'})).ok,false);
    const quote=await b.send('join',{code:created.code});
    assert.equal(quote.variant,variant);
    assert.ok((await b.send('join',{code:created.code,acceptTable:quote.table,acceptStack:100})).ok);
    assert.ok((await a.send('start')).ok);
    assert.ok((await a.send('action',{type:'bet',amount:10,version:a.state.version,code:created.code})).ok);
    if(variant==='dealer'){
      await stop();port=await start();
      a=await connect(port,1);b=await connect(port,2);
      await b.send('profile');
      assert.equal(b.state.players[0].total,10);
    }
    await b.send('profile');
    const stake=await b.send('action',{type:'bet',amount:10,version:b.state.version,code:created.code});
    assert.ok(stake.ok,variant+' '+stake.error+' '+b.state.turnId+' '+b.state.version);
    for(let i=0;i<3;i++){
      await a.send('profile');
      if(a.state.phase==='result')break;
      const actor=a.state.turnId==='1'?a:b;
      assert.ok((await actor.send('action',{type:'stand',version:a.state.version,code:created.code})).ok);
    }
    assert.equal(a.state.phase,'result');
    for(const [i,c] of [a,b].entries()){
      const profile=await c.send('profile');
      const h=profile.items[0];
      assert.equal(h.variant,variant);
      assert.equal(h.rated,variant==='duel');
      assert.equal(profile.wallet.balance,funds[i]+h.delta);
      assert.equal(profile.wallet.reserved,100+h.delta);
      assert.ok(profile.stats.some(s=>s.game==='blackjack'));
    }
    await a.send('admin:finish');
  }

  await stop();port=await start();
  a=await connect(port,1);b=await connect(port,2);
  const oldMoney=(await a.send('profile')).wallet.balance;
  const beforeStats=(await a.send('profile')).stats;
  const demo=await a.send('slots:spin',{wallet:false,bet:5,ref:crypto.randomUUID()});
  assert.equal(demo.spin.after,1000+demo.spin.delta);
  const request={wallet:true,bet:5,ref:crypto.randomUUID()};
  const spin=await a.send('slots:spin',request);
  assert.equal(spin.spin.after,oldMoney+spin.spin.delta);
  assert.equal((await a.send('slots:spin',request)).ok,false);
  assert.equal((await a.send('slots:spin',{...request,bet:-1})).ok,false);
  const info=await a.send('slots:info');
  assert.equal(info.modes[1].spins,1);
  assert.equal(info.modes[0].spins,1);
  assert.equal(info.demo,demo.spin.after);
  assert.equal((await a.send('wallet:ledger')).items[0].game,'slots');
  assert.deepEqual((await a.send('profile')).stats,beforeStats);
  const solo=await a.send('create',{game:'blackjack',auto:false});
  await a.send('bot23:add',{level:'easy'});
  await a.send('start');
  assert.ok((await a.send('leave:now',{code:solo.code,handNo:1})).ok);
  assert.deepEqual((await a.send('profile')).stats,beforeStats);
  const table=await a.send('create',{game:'holdem',wallet:true,stack:100,auto:false,timer:0});
  const price=await b.send('join',{code:table.code});
  await b.send('join',{code:table.code,acceptTable:price.table,acceptStack:100});
  await a.send('start');
  assert.equal(a.state.turnId,'1');
  a.ws.close();
  await new Promise(resolve=>setTimeout(resolve,300));
  assert.equal(b.state.reconnect.length,1);
  assert.ok(b.state.reconnect[0].until>Date.now()+26000);
  a=await connect(port,1);await a.send('profile');
  assert.equal(a.state.reconnect.length,0);
  assert.equal(a.state.deadline,0);
  assert.ok((await a.send('leave:now',{code:table.code,handNo:1})).ok);
  assert.deepEqual((await a.send('profile')).stats,beforeStats);
  assert.equal((await a.send('profile')).wallet.balance,spin.spin.after-5);
  assert.equal((await a.send('wallet:ledger')).items[0].delta,-5);
  await b.send('admin:finish');
  const shared=await a.send('create',{game:'pineapple',timer:0,auto:false});
  await b.send('join',{code:shared.code});await a.send('start');
  assert.equal(a.state.turnId,'2');
  await a.send('leave:now',{code:shared.code,handNo:1});
  assert.ok((await a.send('create',{game:'blackjack'})).ok);
  await b.send('leave:now',{code:shared.code,handNo:1});
  await a.send('admin:finish');
  await stop();port=await start();a=await connect(port,1);
  assert.equal((await a.send('profile')).wallet.balance,spin.spin.after-5);
  assert.equal((await a.send('slots:info')).demo,demo.spin.after);
  const extra=[];
  for(let id=3;id<=23;id++)extra.push(await connect(port,id));
  const first=await a.send('wallet:search');
  const second=await a.send('wallet:search',{offset:20});
  assert.equal(first.total,23);
  assert.equal(first.online,22);
  assert.ok(first.more&&!second.more);
  assert.equal(new Set([...first.players,...second.players].map(p=>p.id)).size,23);
  assert.equal((await a.send('wallet:search',{online:true,offset:20})).players.length,2);
  assert.equal((await a.send('wallet:search',{q:'2'})).players[0].online,false);
  const duplicate=await connect(port,3);
  assert.equal((await a.send('wallet:search')).online,22);
  duplicate.ws.close();
  extra[1].ws.close();
  await new Promise(resolve=>setTimeout(resolve,200));
  assert.equal((await a.send('wallet:search',{online:true})).online,21);
  assert.equal((await extra[0].send('wallet:search',{online:true})).ok,false);
});
