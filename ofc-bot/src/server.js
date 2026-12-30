'use strict';

const express=require('express');
const http=require('node:http');
const path=require('node:path');
const crypto=require('node:crypto');
const {Server}=require('socket.io');

const blackjack=require('./blackjack');
const holdem=require('./holdem');
const pineapple=require('./pineapple');

const local=process.env.LOCAL_GAME==='1' &&
  process.env.NODE_ENV==='development';

const token=process.env.BOT_TOKEN||'';
const port=Number(process.env.PORT||3000);

if(!local&&!token) {
  throw Error('Необходимо установить BOT_TOKEN');
}

const app=express();
const server=http.createServer(app);
const io=new Server(server,{
  maxHttpBufferSize:32768
});

app.disable('x-powered-by');

app.get('/health',(_,res)=>res.send('ok'));

app.get('/config',(_,res)=>res.json({
  local,
  bot:(process.env.BOT_USERNAME||'').trim().replace(/^@/,''),
  shortName:process.env.APP_SHORT_NAME||''
}));

app.use(express.static(path.join(__dirname,'../public')));

function telegram(raw) {
  if(typeof raw!=='string' || raw.length>16384) return null;

  const params=new URLSearchParams(raw);
  const hash=params.get('hash');

  if(!hash||!/^[0-9a-f]{64}$/i.test(hash)) return null;

  const keys=[...params.keys()];
  if(new Set(keys).size!==keys.length) return null;

  params.delete('hash');

  const text=[...params.entries()]
    .sort(([a],[b])=>a<b?-1:a>b?1:0)
    .map(([k,v])=>k+'='+v)
    .join('\n');

  const secret=crypto.createHmac('sha256','WebAppData')
    .update(token).digest();

  const expected=crypto.createHmac('sha256',secret)
    .update(text).digest();

  if(!crypto.timingSafeEqual(expected,Buffer.from(hash,'hex')))
    return null;

  const age=Date.now()/1000-Number(params.get('auth_date'));

  if(!Number.isFinite(age)||age>86400||age< -60) return null;

  const u=JSON.parse(params.get('user')||'null');

  if(!u||!Number.isSafeInteger(u.id)) return null;

  return {
    id:String(u.id),
    username:u.username||'',
    name:[u.first_name,u.last_name].filter(Boolean)
      .join(' ').slice(0,28)||'Игрок',
    photo:typeof u.photo_url==='string' &&
      u.photo_url.startsWith('https://') ? u.photo_url:''
  };
}

io.use((socket,next)=>{
  try {
    const auth=socket.handshake.auth||{};

    if(local) {
      const id=String(auth.dev||'');

      if(!/^[0-9]{1,8}$/.test(id))
        throw Error('Некорректный тестовый ID');

      socket.data.user={
        id:'dev'+id,
        name:'Игрок '+id,
        photo:''
      };
    } else {
      socket.data.user=telegram(auth.initData);
    }

    if(!socket.data.user) throw Error('Нет авторизации');
    next();

  } catch {
    next(Error('Ошибка авторизации Telegram'));
  }
});

const ownerId=local?'dev1':(process.env.ADMIN_TELEGRAM_ID||'').trim();
const bot=require('./telegram').install(app,{
  token,ownerId,enabled:!local&&/^\d+:[\w-]+$/.test(token),
  base:process.env.PUBLIC_APP_URL?.trim()||process.env.RENDER_EXTERNAL_URL
});
const slots=require('./slots');
const balances=new Map();
const pendingAdjustments=new Set();
const balance=id=>balances.get(id)||0;
function wallet(id){
  let reserved=0;
  for(const r of rooms.values()){
    if(!r.settings.wallet)continue;
    const p=r.players.find(p=>p.id===id);
    if(p)reserved+=r.phase==='playing'?r.startBalances[id]:p.abandon?0:p.stack;
  }
  return {balance:balance(id),reserved,available:balance(id)-reserved};
}
function requireOwner(id){
  if(!ownerId||id!==ownerId) throw Error('Только для владельца приложения');
}
const rooms=new Map();
const membership=new Map();
const connections=new Map();
let store;
const databaseUrl=local?'':process.env.DATABASE_URL?.trim();
if(!local&&process.env.RENDER==='true'&&!databaseUrl)
  throw Error('В Render → Environment добавьте DATABASE_URL для PostgreSQL');

function afterSave(fn){
  if(store.flush) store.flush().then(fn,()=>{});
  else fn();
}

const reconnectTimers=new Map();
function clearGrace(p){
  clearTimeout(reconnectTimers.get(p));reconnectTimers.delete(p);
  delete p.reconnectAt;
}
function grace(r,p){
  if(p.online||p.bot23||p.abandon||reconnectTimers.has(p))return;
  p.reconnectAt=Date.now()+30000;
  reconnectTimers.set(p,setTimeout(()=>{
    clearGrace(p);
    if(p.online||rooms.get(r.code)!==r||!r.players.includes(p))return;
    if(r.phase==='playing')detach(r,p);
    else remove(r,p.id);
  },30000));
}
function detach(r,p){
  const id=p.id;
  clearGrace(p);
  if(!r.settings.wallet&&human23(r).every(x=>x===p||x.abandon)){
    destroy(r);return;
  }
  p.abandon=p.leaving=true;
  p.online=false;
  membership.delete(id);
  sendUser(id,'left',{});
  if(r.host===id)r.host=r.players.find(x=>!x.bot23&&!x.leaving)?.id||id;
  if(r.players[r.turn]===p||human23(r).every(x=>x.abandon))update(r);
  else broadcast(r);
}


function freeze(r){
  clearTimeout(r.timer);
  clearTimeout(r.botTimer23);
  if(r.deadline&&!r.players[r.turn]?.reconnectAt) r.remaining=Math.max(1000,r.deadline-Date.now());
  r.deadline=0;
  r.nextAt=0;
}

function resume(r){
  if(r.phase==='playing'){
    const p=r.players[r.turn];
    clearTimeout(r.timer);
    r.deadline=0;
    let ms=r.remaining;
    delete r.remaining;
    for(const seat of human23(r))grace(r,seat);
    if(!p.online){r.remaining=ms;r.deadline=p.reconnectAt||0;broadcast(r);return}
    if(ms!=null){
      const version=r.version;
      r.deadline=Date.now()+ms;
      r.timer=setTimeout(()=>timeExpired22(r,version),ms);
    }
    scheduleBot23(r);
  }
  if(r.phase==='result'&&!r.nextAt&&r.settings.auto&&ready(r)) update(r);
  else broadcast(r);
}

function beginHand(r){
  const hold=r.settings.game!=='pineapple';
  r.startBalances=Object.fromEntries(r.players.map(p=>[p.id,(hold||r.settings.wallet)?p.stack:p.score]));
  r.moves24=[];
  engine(r).begin(r);
}

function integer(v,min,max,fallback) {
  const n=Number(v);

  return Number.isSafeInteger(n)&&n>=min&&n<=max
    ?n:fallback;
}

function settings(raw) {
  const game=raw.game==='blackjack'?'blackjack':raw.game==='pineapple'?'pineapple':'holdem';


  if(raw.wallet===true) amount22(raw.stack,10,10000000);
  const sb=integer(raw.sb,1,100000,5);
  const bb=integer(raw.bb,1,200000,10);
  const stack=integer(raw.stack,10,10000000,1000);
  const ante=integer(raw.ante,0,100000,0);

  if(game==='holdem' && (bb<sb||stack<bb||ante>bb))
    throw Error('Проверьте стек, блайнды и анте');

  return {
    game,
    title:String(raw.title||'Стол друзей').slice(0,32),
    ...(game==='blackjack'?{variant:raw.variant==='duel'?'duel':'dealer',minBet:amount22(raw.minBet??Math.min(10,stack),1,stack)}:{}),
    max:integer(raw.max,2,game==='holdem'?10:game==='blackjack'?6:3,
      game==='holdem'?6:3),
    stack,sb,bb,ante,
    timer:integer(raw.timer,0,120,30),
    delay:integer(raw.delay,2,30,5),
    auto:raw.auto!==false,
    wallet:raw.wallet===true,
    pointValue:raw.wallet===true&&game==='pineapple'
      ?amount22(raw.pointValue??1,1,Math.min(stack,100000)):null,
    rebuy:raw.wallet!==true&&raw.rebuy!==false,
    royalties:raw.royalties!==false
  };
}

function makeCode() {
  for(let i=0;i<200;i++) {
    const c=String(crypto.randomInt(1000,10000));
    if(!rooms.has(c)) return c;
  }
  throw Error('Нет свободных кодов');
}

function engine(r) {
  return r.settings.game==='blackjack'?blackjack:r.settings.game==='holdem'?holdem:pineapple;
}

function userRoom(id) {
  return rooms.get(membership.get(id));
}

function sendUser(id,event,data) {
  if(!store.flush) return io.to('u:'+id).emit(event,data);
  const payload=structuredClone(data);
  afterSave(()=>io.to('u:'+id).emit(event,payload));
}

function add(r,u) {
  if(r.settings.wallet&&pendingAdjustments.has(u.id))
    throw Error('Баланс обновляется, повторите вход');
  if(r.settings.wallet&&wallet(u.id).available<r.settings.stack)
    throw Error('Не хватает фишек. Для входа нужно '+r.settings.stack+', доступно '+wallet(u.id).available);
  if(r.players.length>=r.settings.max)
    throw Error('Нет свободных мест');

  if(r.phase==='playing')
    throw Error('Дождитесь завершения раздачи');

  r.players.push({
    ...u,
    online:true,
    stack:r.settings.stack,
    score:0,
    cards:[],
    bet:0,
    total:0,
    last:''
  });

  initPlayer22(r,r.players[r.players.length-1]);
  membership.set(u.id,r.code);
}

function publicState(r,id) {
  let data;

  if(r.phase==='lobby') {
    data={
      players:r.players.map(p=>({
        id:p.id,
        name:p.name,
        photo:p.photo,
        online:p.online,
        stack:p.stack,
        score:p.score
      }))
    };
  } else {
    data=engine(r).view(r,id);
  }

  return {
    ...data,
    invitation:r.invitation,
    chat:r.chat,
    management:public22(r,id),
    bots23:botPublic23(r),
    code:r.code,
    settings:r.settings,
    phase:r.phase,
    host:r.host,
    handNo:r.handNo,
    reconnect:r.players.filter(x=>x.reconnectAt&&!x.online).map(x=>({name:x.name,until:x.reconnectAt})),
    turnId:r.phase==='playing'?r.players[r.turn]?.id:null,
    deadline:r.deadline||0,
    nextAt:r.nextAt||0,
    version:r.version,
    result:r.result,
    now:Date.now()
  };
}

function broadcast(r) {
  if(!hasOnlineHuman23(r)&&human23(r).some(p=>!p.leaving)&&!r.players.some(p=>p.abandon)) freeze(r);
  store.persist(r);
  for(const p of r.players) {
    if(!p.bot23&&!p.abandon)
      sendUser(p.id,'state',publicState(r,p.id));
  }
}

function destroy(r) {
  for(const seat of r.players)clearGrace(seat);
  clearTimeout(r.botTimer23);
  clearTimeout(r.timer);
  store.remove(r.code);
  rooms.delete(r.code);

  for(const p of r.players) {
    if(membership.get(p.id)===r.code){membership.delete(p.id);sendUser(p.id,'left',{})}
  }
}

function remove(r,id) {
  const i=r.players.findIndex(x=>x.id===id);

  if(i<0) return;

  clearGrace(r.players[i]);
  remember22(r,id);
  r.players.splice(i,1);

  if(i<=r.button) r.button--;

  if(membership.get(id)===r.code){membership.delete(id);sendUser(id,'left',{})}

  if(!human23(r).length) {
    destroy(r);
    return;
  }

  if(r.host===id)
    r.host=(
      r.players.find(x=>!x.bot23&&x.online)||
      r.players.find(x=>!x.bot23)
    ).id;

  broadcast(r);
}

function ready(r) {
  if(r.settings.game==='blackjack'){
    const seats=r.players.filter(p=>p.online&&p.stack>0&&!p.leaving);
    return !r.result?.cancelled&&seats.some(p=>!p.bot23)&&seats.length>=(r.settings.variant==='duel'?2:1);
  }
  if(r.settings.game==='holdem')
    return r.players.filter(x=>x.online&&x.stack>0).length>=2;

  return r.players.length>=2 && r.players.every(x=>x.online&&(!r.settings.wallet||x.stack>0));
}

function update(r) {
  clearTimeout(r.botTimer23);
  clearTimeout(r.timer);

  delete r.remaining;
  // A detached seat never holds up a live table.
  while(r.phase==='playing'&&(r.players[r.turn].abandon||human23(r).every(p=>p.abandon))){
    if(r.settings.game==='holdem')holdem.action(r,r.players[r.turn].id,{type:'fold'});
    else engine(r).automatic(r);
  }
  r.version++;
  r.bankUsedTurn22=false;
  r.deadline=0;
  r.nextAt=0;
  r.lastActivity=Date.now();

  if(r.phase==='playing') {
    const p=r.players[r.turn];

    if(!p.online&&!p.leaving){
      grace(r,p);
      r.remaining=r.settings.timer?(p.fantasy?Math.max(90,r.settings.timer):r.settings.timer)*1000:undefined;
      r.deadline=p.reconnectAt;
      broadcast(r);return;
    }
    const seconds=p.online?(p.fantasy&&r.settings.timer?Math.max(90,r.settings.timer):r.settings.timer):
      Math.min(8,r.settings.timer||8);

    if(seconds) {
      r.deadline=Date.now()+seconds*1000;

      const version=r.version;

      r.timer=setTimeout(()=>{
        if(!rooms.has(r.code)||r.version!==version) return;

        try {
          const player=r.players[r.turn];

          if(r.settings.game==='holdem') {
            holdem.action(r,player.id,{
              type:player.bet>=r.price?'check':'fold'
            });
          } else engine(r).automatic(r);

          update(r);

        } catch(e) {
          console.error('Timer:',e);
        }
      },seconds*1000);
    }

  } else if(r.phase==='result') {
    // Each settled hand is the ledger entry. A seat reserves its stack until exit.
    if(r.settings.wallet&&r.archived!==r.handNo){
      for(const p of r.players){
        const delta=p.stack-r.startBalances[p.id];
        balances.set(p.id,balance(p.id)+delta);
      }
    }
    store.persist(r);
    botRebuy23(r);
    const departing=r.players.filter(p=>p.leaving);

    for(const p of departing) {
      remove(r,p.id);
      if(!rooms.has(r.code)) return;
    }

    if(r.settings.auto&&!r.paused&&!r.requests.size&&ready(r)&&hasOnlineHuman23(r)) {
      r.nextAt=Date.now()+r.settings.delay*1000;

      r.timer=setTimeout(()=>{
        if(!rooms.has(r.code)||r.phase!=='result') return;

        if(ready(r)&&!r.paused&&!r.requests.size&&hasOnlineHuman23(r)) {
          beginHand(r);
          update(r);
        } else {
          r.nextAt=0;
          broadcast(r);
        }
      },r.settings.delay*1000);
    }
  }

  broadcast(r);
  if(hasOnlineHuman23(r)||human23(r).every(p=>p.leaving)) scheduleBot23(r);
}


// ANANAS_SERVER_22

function amount22(value,min,max) {
  const n=Number(value);

  if(!Number.isSafeInteger(n)||n<min||n>max)
    throw Error('Недопустимое числовое значение');

  return n;
}

function initRoom22(r,raw) {
  r.paused=false;
  r.locked=false;
  r.requests=new Map();
  r.history22=[];
  r.bankUsedTurn22=false;

  r.extra22={
    bank:integer(raw.bank,0,600,60),
    rebuyAmount:integer(
      raw.rebuyAmount,10,10000000,r.settings.stack
    ),
    maxRebuys:integer(raw.maxRebuys,0,100,0),
    approval:raw.approval===true
  };

  const password=String(raw.password||'').trim();

  if(password.length>32)
    throw Error('Пароль должен содержать до 32 символов');

  r.password22=password?crypto.scryptSync(password,r.uid,32).toString('hex'):'';
}

function initPlayer22(r,p) {
  p.bank22=r.extra22.bank;
  p.initial22=p.stack;
  p.extraChips22=0;
  p.rebuys22=0;
  p.grants22=0;
}

function statistics22(r) {
  const hold=r.settings.game!=='pineapple';

  const result=r.players.map(p=>{
    const initial=p.initial22??r.settings.stack;
    const extra=p.extraChips22||0;
    const stack=p.stack||0;

    return {
      id:p.id,
      name:p.name,
      online:p.online,
      initial,
      extra,
      stack,
      committed:r.phase==='playing'&&hold?
        (p.total||0):0,
      rebuys:p.rebuys22||0,
      grants:p.grants22||0,
      result:hold?
        stack-initial-extra:
        (p.score||0),
      left:false
    };
  });

  return [...r.history22,...result];
}

function public22(r,id) {
  const p=r.players.find(x=>x.id===id);

  return {
    paused:r.paused,
    locked:r.locked,
    password:!!r.password22,
    bank:p?.bank22||0,
    bankUsed:!!r.bankUsedTurn22,
    options:r.extra22,
    stats:statistics22(r),
    requested:r.requests.has(id),
    requests:r.host===id?
      [...r.requests.values()]:[]
  };
}

function requireHost22(r,id) {
  if(!r||r.host!==id)
    throw Error('Действие доступно только администратору');
}

function between22(r) {
  if(r.phase==='playing')
    throw Error('Дождитесь окончания раздачи');
}

function grant22(r,p,amount,rebuy=false) {
  if(r.settings.wallet) throw Error('За этим столом нельзя создавать фишки');
  if(r.settings.game==='pineapple')
    throw Error('В этом режиме докупки недоступны');

  between22(r);

  amount=amount22(amount,1,10000000);

  if(p.stack+amount>100000000)
    throw Error('Превышен максимальный стек');

  if(rebuy) {
    if(!r.settings.rebuy)
      throw Error('Докупки отключены');

    if(p.stack!==0)
      throw Error('Докупка доступна при нулевом стеке');

    if(r.extra22.maxRebuys>0&&
       p.rebuys22>=r.extra22.maxRebuys)
      throw Error('Лимит докупок исчерпан');

    p.rebuys22++;
  } else {
    p.grants22++;
  }

  p.stack+=amount;
  p.extraChips22+=amount;
  r.requests.delete(p.id);
}

function start22(r) {
  if(r.paused) throw Error('Игра находится на паузе');

  if(r.requests.size)
    throw Error('Сначала обработайте запросы на докупку');

  beginHand(r);
  update(r);
}

function remember22(r,id) {
  const record=statistics22(r).find(
    x=>x.id===id&&!x.left
  );

  if(record) {
    record.left=true;
    record.online=false;
    r.history22.push(record);
  }

  r.requests.delete(id);
}

function player22(r,id) {
  const p=r.players.find(x=>x.id===String(id));

  if(!p) throw Error('Игрок не найден');

  return p;
}

function timeExpired22(r,version) {
  if(!rooms.has(r.code)||r.version!==version)
    return;

  if(r.phase!=='playing') return;

  const player=r.players[r.turn];

  if(!player) return;

  try {
    if(r.settings.game==='holdem') {
      holdem.action(r,player.id,{
        type:player.bet>=r.price?'check':'fold'
      });
    } else {
      engine(r).automatic(r);
    }

    update(r);
  } catch(e) {
    console.error('Ошибка таймера:',e);
  }
}

function events22(socket,id,on) {

  on('admin:lock',raw=>{
    const r=userRoom(id);

    requireHost22(r,id);

    r.locked=!!raw.value;

    broadcast(r);
  });

  on('admin:pause',raw=>{
    const r=userRoom(id);

    requireHost22(r,id);

    r.paused=!!raw.value;

    if(r.phase!=='playing') {
      update(r);
    } else {
      broadcast(r);
    }
  });

  on('admin:transfer',raw=>{
    const r=userRoom(id);

    requireHost22(r,id);

    const p=player22(r,raw.id);

    if(p.bot23)
      throw Error('Нельзя передать права боту');

    if(!p.online||p.leaving)
      throw Error('Игрок должен быть подключён');

    r.host=p.id;

    broadcast(r);
  });

  on('admin:kick',raw=>{
    const r=userRoom(id);

    requireHost22(r,id);
    between22(r);

    const p=player22(r,raw.id);

    if(p.id===id)
      throw Error('Нельзя исключить самого себя');

    remove(r,p.id);

    if(rooms.has(r.code)) update(r);
  });

  on('admin:grant',raw=>{
    const r=userRoom(id);

    requireHost22(r,id);

    const p=player22(r,raw.id);

    grant22(r,p,raw.amount);

    update(r);
  });

  on('admin:settings',raw=>{
    const r=userRoom(id);

    requireHost22(r,id);
    between22(r);

    const s={...r.settings};

    const timer=amount22(raw.timer,0,120);
    const delay=amount22(raw.delay,2,30);

    if(s.game==='holdem') {
      const sb=amount22(raw.sb,1,100000);
      const bb=amount22(raw.bb,1,200000);
      const ante=amount22(raw.ante,0,100000);

      if(sb>bb||ante>bb)
        throw Error('Проверьте блайнды и анте');

      s.sb=sb;
      s.bb=bb;
      s.ante=ante;
    }

    s.timer=timer;
    s.delay=delay;
    s.auto=!!raw.auto;

    r.settings=s;

    update(r);
  });

  on('admin:finish',()=>{
    const r=userRoom(id);

    requireHost22(r,id);
    between22(r);

    destroy(r);
  });

  on('chips:request',()=>{
    const r=userRoom(id);

    if(!r) throw Error('Вы не в комнате');

    between22(r);

    if(r.settings.game==='pineapple'||!r.settings.rebuy)
      throw Error('Докупки отключены');

    const p=player22(r,id);

    if(p.stack!==0)
      throw Error('Докупка доступна при нулевом стеке');

    if(r.extra22.maxRebuys>0&&
       p.rebuys22>=r.extra22.maxRebuys)
      throw Error('Лимит докупок исчерпан');

    if(r.requests.has(id))
      throw Error('Запрос уже отправлен');

    if(r.extra22.approval&&id!==r.host) {
      r.requests.set(id,{
        id,
        name:p.name,
        amount:r.extra22.rebuyAmount
      });

      update(r);

      return {pendingApproval:true};
    }

    grant22(r,p,r.extra22.rebuyAmount,true);

    update(r);
  });

  on('chips:answer',raw=>{
    const r=userRoom(id);

    requireHost22(r,id);
    between22(r);

    const request=r.requests.get(String(raw.id));

    if(!request) throw Error('Запрос не найден');

    if(raw.approve===true) {
      const p=player22(r,request.id);

      grant22(r,p,request.amount,true);
    }

    r.requests.delete(request.id);

    sendUser(request.id,'notice22',{
      text:raw.approve===true?
        'Докупка подтверждена':
        'Докупка отклонена'
    });

    update(r);
  });

  on('game:timebank',raw=>{
    const r=userRoom(id);

    if(!r||r.phase!=='playing')
      throw Error('Нет активной раздачи');

    if(raw.version!==r.version||raw.code!==r.code)
      throw Error('Ход уже изменился');

    const p=r.players[r.turn];

    if(!p||p.id!==id||!p.online)
      throw Error('Сейчас не ваш ход');

    if(!r.deadline||r.deadline<=Date.now())
      throw Error('Таймер недоступен');

    if(r.bankUsedTurn22)
      throw Error('Таймбанк уже использован на этом ходу');

    if(p.bank22<=0)
      throw Error('Таймбанк закончился');

    const amount=Math.min(15,p.bank22);

    p.bank22-=amount;
    r.bankUsedTurn22=true;

    clearTimeout(r.timer);

    r.deadline+=amount*1000;

    const version=r.version;

    r.timer=setTimeout(
      ()=>timeExpired22(r,version),
      Math.max(0,r.deadline-Date.now())
    );

    broadcast(r);
  });
}



// ANANAS_SERVER_23

const ai23=require('./ai23');

const NAMES23=[
  'Алекс',
  'Маркус',
  'Джек',
  'София',
  'Лео',
  'Оливия',
  'Майк',
  'Ник',
  'Макс',
  'Миа',
  'Даниэль',
  'Алиса',
  'Джеймс',
  'Луна',
  'Виктор',
  'Крис'
];

function human23(r){

  return r.players.filter(
    p=>!p.bot23
  );
}

function hasOnlineHuman23(r){

  return r.players.some(
    p=>!p.bot23&&p.online&&!p.leaving
  );
}

function canRaise23(r,p){

  const opponent=r.players.some(
    x=>x!==p&&!x.fold&&x.stack>0
  );

  return opponent&&
    p.stack+p.bet>r.price&&
    (
      p.actedAt===null||
      r.price-p.actedAt>=r.minRaise
    );
}

function addBot23(r,level){
  if(r.settings.wallet) throw Error('На балансе играют только люди');

  if(r.settings.game==='pineapple'&&r.phase!=='lobby')
    throw Error('Добавьте ботов до первой раздачи');

  if(r.phase==='playing')
    throw Error('Дождитесь завершения раздачи');

  if(r.players.length>=r.settings.max)
    throw Error('Нет свободных мест');

  const allowed=[
    'easy','normal','hard','expert'
  ];

  if(!allowed.includes(level))
    throw Error('Неизвестная сложность');

  const available=NAMES23.filter(
    name=>!r.players.some(p=>p.name===name)
  );

  const name=available.length?
    available[crypto.randomInt(available.length)]:
    'Бот '+r.players.length;

  const p={

    id:'bot23_'+crypto.randomUUID(),

    name,

    photo:'',

    bot23:true,

    level23:level,

    online:true,

    stack:r.settings.stack,

    score:0,

    cards:[],

    bet:0,

    total:0,

    last:'',

    fold:true
  };

  initPlayer22(r,p);

  r.players.push(p);
}

function botRebuy23(r){

  if(
    r.settings.game==='pineapple'||
    r.phase!=='result'||
    !r.settings.rebuy||
    r.extra22.approval
  ) return;

  for(const p of r.players){

    if(!p.bot23||p.stack!==0) continue;

    if(
      r.extra22.maxRebuys>0&&
      p.rebuys22>=r.extra22.maxRebuys
    ) continue;

    try{

      grant22(
        r,p,r.extra22.rebuyAmount,true
      );

    }catch(e){
      console.error('Bot rebuy:',e.message);
    }
  }
}

function botMove23(r){

  const p=r.players[r.turn];

  if(!p||!p.bot23)
    return false;

  const opponents=r.players.filter(
    x=>x!==p&&!x.fold
  ).length;

  const pot=r.players.reduce(
    (sum,x)=>sum+(x.total||0),0
  );

  const distance=(
    r.turn-r.button+r.players.length
  )%r.players.length;

  const position=distance===0?
    1:
    distance/r.players.length;

  // ИИ получает только собственные карты,
  // общие карты и доступные параметры ставок.

  const info={

    level:p.level23,

    hand:p.cards.map(c=>({...c})),

    board:r.board.map(c=>({...c})),

    opponents,

    stack:p.stack,

    bet:p.bet,

    price:r.price,

    minRaise:r.minRaise,

    pot,

    bb:r.settings.bb,

    canRaise:canRaise23(r,p),

    position
  };

  let move;

  try{

    move=ai23.decision(info);

  }catch(e){

    console.error('AI calculation:',e);

    move={
      type:p.bet>=r.price?'check':'fold'
    };
  }

  try{

    holdem.action(r,p.id,move);

  }catch(e){

    console.error('AI action:',e.message);

    if(
      r.phase==='playing'&&
      r.players[r.turn]===p
    ){

      holdem.action(r,p.id,{
        type:p.bet>=r.price?'check':'fold'
      });

    }else{

      throw e;
    }
  }

  return true;
}

function scheduleBot23(r){

  clearTimeout(r.botTimer23);

  if(r.phase!=='playing'||r.settings.wallet) return;

  const p=r.players[r.turn];

  if(!p||!p.bot23) return;

  const version=r.version;
  const botId=p.id;

  let delay=r.settings.game==='pineapple'?crypto.randomInt(450,950):crypto.randomInt(800,2101);

  if(r.deadline){

    delay=Math.min(
      delay,
      Math.max(40,r.deadline-Date.now()-150)
    );
  }

  r.botTimer23=setTimeout(()=>{

    if(rooms.get(r.code)!==r) return;

    if(r.version!==version) return;

    if(r.phase!=='playing') return;

    if(r.players[r.turn]?.id!==botId)
      return;

    try{

      if(r.settings.game==='blackjack'){blackjack.bot(r);update(r)}
      else if(r.settings.game==='pineapple'){
        const moves=require('./ofc-bot').choose(p.board,p.cards,p.level23,r.settings.royalties);
        pineapple.action(r,p.id,{moves});
        update(r);
      }else if(botMove23(r)) update(r);

    }catch(e){

      console.error('Bot turn:',e);
      if(r.settings.game!=='holdem'&&r.phase==='playing'&&r.version===version){
        engine(r).automatic(r);
        update(r);
      }
    }

  },delay);
}

function botPublic23(r){

  return r.players
    .filter(p=>p.bot23)
    .map(p=>({

      id:p.id,

      name:p.name,

      level:p.level23,

      score:p.score,stack:p.stack
    }));
}

function botEvents23(socket,id,on){

  on('bot23:add',raw=>{

    const r=userRoom(id);

    requireHost22(r,id);
    between22(r);

    addBot23(r,String(raw.level||'normal'));

    update(r);
  });

  on('bot23:fill',raw=>{

    const r=userRoom(id);

    requireHost22(r,id);
    between22(r);

    if(r.settings.wallet) throw Error('На балансе играют только люди');

    const level=String(raw.level||'normal');

    const count=r.settings.max-r.players.length;

    if(count<=0)
      throw Error('Все места заняты');

    for(let i=0;i<count;i++)
      addBot23(r,level);

    update(r);
  });

  on('bot23:remove',raw=>{

    const r=userRoom(id);

    requireHost22(r,id);
    between22(r);

    const p=player22(r,raw.id);

    if(!p.bot23)
      throw Error('Это не бот');

    remove(r,p.id);

    if(rooms.has(r.code)) update(r);
  });

  on('bot23:clear',()=>{

    const r=userRoom(id);

    requireHost22(r,id);
    between22(r);

    const bots=r.players.filter(p=>p.bot23);

    for(const p of bots){

      remove(r,p.id);

      if(!rooms.has(r.code)) return;
    }

    update(r);
  });

  on('bot23:level',raw=>{

    const r=userRoom(id);

    requireHost22(r,id);
    between22(r);

    const p=player22(r,raw.id);

    if(!p.bot23)
      throw Error('Это не бот');

    const allowed=[
      'easy','normal','hard','expert'
    ];

    if(!allowed.includes(raw.level))
      throw Error('Некорректная сложность');

    p.level23=raw.level;

    broadcast(r);
  });
}


io.on('connection',socket=>{
  const user=socket.data.user;
  const id=user.id;

  const firstVisit=store.identify(user);
  socket.join('u:'+id);

  connections.set(id,(connections.get(id)||0)+1);
  if(connections.get(id)===1){
    if(ownerId)sendUser(ownerId,'presence:changed',{});
    const count=connections.size;
    Promise.resolve(firstVisit).then(first=>bot.entered(user,first,count))
      .catch(()=>console.warn('Telegram · не удалось уведомить о входе'));
  }else Promise.resolve(firstVisit).catch(()=>{});
  afterSave(()=>socket.emit('hello',{...user,admin:id===ownerId}));

  const current=userRoom(id);

  if(current) {
    const p=current.players.find(x=>x.id===id);

    if(p) {
      const wake=!hasOnlineHuman23(current);
      const resumeTurn=current.phase==='playing'&&current.players[current.turn]===p&&!!p.reconnectAt;
      clearGrace(p);
      Object.assign(p,user,{online:true,leaving:false});
      if(wake||resumeTurn||current.phase==='result') resume(current);
      else broadcast(current);
    }
  }

  let count=0;
  let since=Date.now();

  function on(event,handler) {
    socket.on(event,async(raw,ack)=>{
      try {
        if(Date.now()-since>5000) {
          count=0;
          since=Date.now();
        }

        if(++count>50) throw Error('Слишком много запросов');

        const result=handler(raw||{})||{};
        let response;
        try{
          response=await result;
          await store.flush?.();
        }catch{
          throw Error('Нет связи с базой данных');
        }

        if(typeof ack==='function')
          ack({ok:true,...response});

      } catch(e) {
        if(typeof ack==='function')
          ack({ok:false,error:e.message});
      }
    });
  }

  events22(socket,id,on);
  botEvents23(socket,id,on);

  on('profile',async raw=>({
    ...await store.profile(id,raw.before),wallet:wallet(id),admin:id===ownerId
  }));

  on('rating:reset',raw=>{
    requireOwner(id);
    const target=String(raw.id||'');
    const expected=amount22(raw.expected,1,2147483647);
    return Promise.resolve(store.resetRating(target,expected)).then(changed=>{
      if(changed) sendUser(target,'rating:reset',{});
      return {changed:!!changed};
    });
  });
  on('wallet:ledger',raw=>store.ledger(id,amount22(raw.offset??0,0,100000000)));
  on('slots:info',async()=>({...await store.slotStats(id),available:wallet(id).available,pay:slots.pay}));
  on('slots:spin',async raw=>{
    if(userRoom(id))throw Error('Сначала выйдите из комнаты');
    if(pendingAdjustments.has(id))throw Error('Дождитесь предыдущей операции');
    if(typeof raw.ref!=='string'||!/^[a-f0-9-]{36}$/.test(raw.ref)||typeof raw.wallet!=='boolean')throw Error('Неверный запрос');
    const bet=amount22(raw.bet,1,1000);
    if(![1,5,10,25,50,100,250,500,1000].includes(bet))throw Error('Ставка недоступна');
    pendingAdjustments.add(id);
    try{
      const data=await store.slotStats(id);
      const cash=raw.wallet;
      const before=cash?wallet(id).available:data.demo||1000;
      if(before<bet)throw Error('Недостаточно фишек. Уменьшите ставку');
      const result=slots.draw(),payout=result.multiplier*bet,delta=payout-bet;
      const d={...result,bet,delta,payout,after:before+delta,wallet:cash,at:Date.now(),classic:!!raw.classic};
      if(!await store.spin(id,raw.ref,d))throw Error('Повторная прокрутка отклонена');
      if(cash)balances.set(id,balance(id)+delta);
      const stats=data.modes[Number(cash)];
      stats.spins++;stats.net+=delta;
      if(result.index>=0)stats.counts[result.index]++;
      return {spin:d,stats};
    }finally{pendingAdjustments.delete(id)}
  });

  on('leave:now',raw=>{
    const r=userRoom(id);
    if(!r)return;
    if(raw.code!==r.code||raw.handNo!==r.handNo)throw Error('Раздача изменилась');
    if(r.phase!=='playing'){remove(r,id);return}
    detach(r,player22(r,id));
  });

  on('wallet:search',async raw=>{
    requireOwner(id);
    const offset=amount22(raw.offset??0,0,100000000);
    const ids=[...connections.keys()];
    const {players,total}=await store.search(String(raw.q||'').trim().slice(0,40),offset,raw.online===true?ids:null);
    return {total,online:ids.length,more:players.length>20,
      players:players.slice(0,20).map(p=>({...p,online:connections.has(p.id),...wallet(p.id)}))};
  });

  function adjust(raw,direction){
    requireOwner(id);
    const target=String(raw.id||'');
    const amount=amount22(raw.amount,1,10000000);
    if(!/^(?:dev)?[0-9]{1,16}$/.test(target)||typeof raw.ref!=='string'||!/^[a-f0-9-]{36}$/.test(raw.ref))
      throw Error('Проверьте получателя и номер операции');
    if(pendingAdjustments.has(target)) throw Error('Дождитесь предыдущей операции');
    const available=wallet(target).available;
    if(direction<0&&amount>available) throw Error('Свободно только '+available+' фишек');
    if(raw.expected!==undefined&&raw.expected!==available)
      throw Error('Баланс изменился, выберите игрока заново');
    pendingAdjustments.add(target);
    return (async()=>{
      try{
        const added=await store.adjust(raw.ref,id,target,amount,direction);
        if(added){
          balances.set(target,balance(target)+direction*amount);
          sendUser(target,'credited',{amount:amount*direction,wallet:wallet(target)});
        }
        return {added:!!added,...wallet(target)};
      }finally{pendingAdjustments.delete(target)}
    })();
  }
  on('wallet:credit',raw=>adjust(raw,1));
  on('wallet:debit',raw=>adjust(raw,-1));

  on('invite:renew',()=>{
    const r=userRoom(id);
    requireHost22(r,id);
    r.invitation=crypto.randomBytes(16).toString('hex');
    broadcast(r);
  });

  on('chat',raw=>{
    const r=userRoom(id);
    if(!r||!player22(r,id).online) throw Error('Вы не за столом');
    const text=typeof raw.text==='string'?raw.text.replace(/\s+/g,' ').trim():'';
    if(!text||text.length>400) throw Error('Введите от 1 до 400 символов');
    const at=Date.now();
    if(at-(r.chat.findLast(m=>m.id===id)?.at||0)<800) throw Error('Подождите секунду');
    r.chat.push({id,name:user.name,text,at});
    r.chat=r.chat.slice(-100);
    store.persist(r);
    for(const p of human23(r))if(!p.abandon)sendUser(p.id,'chat',{code:r.code,message:r.chat.at(-1)});
  });

  on('create',raw=>{
    if(userRoom(id)) throw Error('Сначала выйдите из комнаты');

    const code=makeCode();

    const r={
      code,
      uid:crypto.randomUUID(),
      invitation:crypto.randomBytes(16).toString('hex'),
      chat:[],
      settings:settings(raw),
      host:id,
      players:[],
      phase:'lobby',
      button:-1,
      handNo:0,
      turn:0,
      version:0,
      result:null,
      lastActivity:Date.now()
    };

    initRoom22(r,raw);
    add(r,user);
    rooms.set(code,r);
    broadcast(r);

    return {code};
  });

  on('join',raw=>{
    const code=String(raw.code||'');
    const r=rooms.get(code);

    if(!r) throw Error('Комната не найдена');

    if(raw.invitation!=null&&raw.invitation!==r.invitation)
      throw Error('Приглашение устарело');

    if(userRoom(id)===r) {
      broadcast(r);
      return;
    }

    if(userRoom(id)) throw Error('Сначала выйдите из комнаты');

    if(r.locked)
      throw Error('Комната закрыта администратором');

    if(r.settings.wallet&&(raw.acceptTable!==r.uid||raw.acceptStack!==r.settings.stack))
      return {game:r.settings.game,variant:r.settings.variant,buyIn:r.settings.stack,table:r.uid,pointValue:r.settings.pointValue,available:wallet(id).available};

    if(r.password22){
      const password=String(raw.password||'').trim();
      if(Date.now()-(socket.data.attempt||0)<1000) throw Error('Подождите секунду');
      socket.data.attempt=Date.now();
      if(password.length>32||!password||
        !crypto.timingSafeEqual(crypto.scryptSync(password,r.uid,32),Buffer.from(r.password22,'hex')))
        throw Error('Введите правильный пароль комнаты');
    }

    if(r.phase==='result'&&r.settings.game==='pineapple')
      throw Error('В Ананас можно войти до первой раздачи');

    add(r,user);
    resume(r);
  });

  on('start',()=>{
    const r=userRoom(id);

    if(!r||r.host!==id) throw Error('Только для хозяина');
    if(r.phase==='playing') throw Error('Раздача уже идёт');

    start22(r);
  });

  on('action',raw=>{
    const r=userRoom(id);

    if(!r||r.phase!=='playing') throw Error('Нет активной раздачи');

    if(raw.code!==r.code||raw.version!==r.version)
      throw Error('Состояние игры изменилось');

    engine(r).action(r,id,raw);
    update(r);
  });

  on('rebuy',()=>{
    throw Error('Используйте новое меню докупки');
  });

  on('leave',()=>{
    const r=userRoom(id);

    if(!r) return;

    if(r.phase==='playing') {
      const p=r.players.find(x=>x.id===id);
      p.leaving=true;
      p.online=false;

      if(r.players[r.turn]===p) {
        if(r.settings.game==='holdem')
          holdem.action(r,id,{type:'fold'});
        else engine(r).automatic(r);

        update(r);
      } else broadcast(r);

      return {pending:true};
    }

    remove(r,id);
  });

  on('emoji',raw=>{
    const r=userRoom(id);

    if(!r) return;

    const allowed=['👍','😂','🔥','👏','😎','🤝','😡','🍀'];

    if(!allowed.includes(raw.e)) return;

    if(Date.now()-(socket.data.lastEmoji||0)<1000) return;

    socket.data.lastEmoji=Date.now();

    for(const p of r.players)if(!p.abandon)
      sendUser(p.id,'emoji',{name:user.name,e:raw.e});
  });

  socket.on('disconnect',()=>{
    const n=(connections.get(id)||1)-1;

    if(n>0) {
      connections.set(id,n);
      return;
    }

    connections.delete(id);
    bot.left(id);
    if(ownerId)sendUser(ownerId,'presence:changed',{});

    const r=userRoom(id);
    if(!r) return;

    const p=r.players.find(x=>x.id===id);
    p.online=false;

    if(r.phase==='playing'){
      grace(r,p);
      if(r.players[r.turn]===p){
        clearTimeout(r.timer);
        r.remaining=r.deadline?Math.max(1000,r.deadline-Date.now()):undefined;
        r.deadline=p.reconnectAt;
      }
    }
    broadcast(r);
  });
});

async function shutdown(){
  for(const r of rooms.values()){
    freeze(r);
    store.persist(r);
  }
  await store.close();
  process.exit(0);
}
async function start(){
  store=databaseUrl
    ?await require('./postgres').openPostgres(databaseUrl)
    :require('./store').openStore(process.env.DB_PATH||
      path.join(__dirname,'../data',local?'local.sqlite':'ananas.sqlite'));
  for(const row of await store.balances()) balances.set(row.player,row.balance);
  for(const r of await store.restore()){
    freeze(r);
    rooms.set(r.code,r);
    for(const p of r.players)delete p.reconnectAt;
    if(r.phase==='playing'&&r.players.some(p=>p.abandon)){
      for(const p of human23(r))if(!p.abandon){membership.set(p.id,r.code);grace(r,p)}
      if(human23(r).every(p=>p.abandon))update(r);
      continue;
    }
    if(human23(r).every(p=>p.leaving)){
      destroy(r);
      continue;
    }
    for(const p of human23(r))if(!p.abandon)membership.set(p.id,r.code);
    for(const p of human23(r)){
      if(r.phase==='result'&&p.leaving) remove(r,p.id);
    }
  }
  await store.flush?.();
  process.once('SIGINT',shutdown);
  process.once('SIGTERM',shutdown);
  server.listen(port,local?'127.0.0.1':'0.0.0.0',()=>{
    console.log('ANANAS 2.4.14 · '+(databaseUrl?'PostgreSQL':'SQLite')+' · порт '+server.address().port);
    void bot.start();
    if(local) console.log('http://127.0.0.1:'+server.address().port+'/?dev=1');
  });
}
start().catch(e=>{
  const code=/^[A-Z0-9_]{2,30}$/.test(e.code||'')?e.code:'';
  console.error('Ошибка запуска базы данных',code,databaseUrl?'Проверьте DATABASE_URL и доступность PostgreSQL':'Проверьте DB_PATH');
  process.exit(1);
});


