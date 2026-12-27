'use strict';

const app=document.getElementById('app');
const notice=document.getElementById('notice');
const tg=window.Telegram?.WebApp;

try {
  tg?.ready();
  tg?.expand();
  tg?.setHeaderColor('#080b16');
  tg?.setBackgroundColor('#080b16');
  tg?.disableVerticalSwipes?.();
} catch {}

let config={};
let socket;
let me=null;
let state=null;
let online=false;
let busy=false;
let screen='home';
let game='holdem';
let walletMode=false;
let selected=null;
let placed=[];
let offset=0;
let activeVersion='';
let toastTimer;
let awaitingLeave=false;

const qs=new URLSearchParams(location.search);

let invite=tg?.initDataUnsafe?.start_param||qs.get('tgWebAppStartParam')||qs.get('room')||'';

const suits={s:'♠',h:'♥',d:'♦',c:'♣'};
const ranks={11:'J',12:'Q',13:'K',14:'A'};
const emojis=['👍','😂','🔥','👏','😎','🤝','😡','🍀'];

const themes={
  emerald:['#13725a','#08372f'],
  blue:['#244b91','#10254f'],
  purple:['#583585','#2e154c'],
  wine:['#873647','#421522'],
  black:['#363947','#141622']
};

function esc(value) {
  return String(value??'').replace(/[&<>"']/g,c=>({
    '&':'&amp;','<':'&lt;','>':'&gt;',
    '"':'&quot;',"'":'&#39;'
  })[c]);
}

function pref(key,def='') {
  try{return localStorage.getItem('ananas_'+key)||def}
  catch{return def}
}

function save(key,value) {
  try{localStorage.setItem('ananas_'+key,value)}catch{}
}

function setTheme(name) {
  const palette=themes[name]||themes.emerald;
  document.documentElement.style.setProperty('--felt',palette[0]);
  document.documentElement.style.setProperty('--felt2',palette[1]);
}

setTheme(pref('theme','emerald'));

function toast(text) {
  const feedback=document.querySelector('.club24[open] output');
  if(feedback){feedback.textContent=text;return}
  notice.textContent=text;
  notice.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>notice.classList.remove('visible'),2700);
}

function haptic() {
  if(pref('vibration','1')!=='1') return;
  try {tg?.HapticFeedback?.impactOccurred('light')}catch{}
}

function btn(title,action,cls='',attrs='') {
  return `<button type="button"
    class="btn ${cls}" data-action="${action}" ${attrs}>
    ${title}</button>`;
}

function avatar(p) {
  return `<div class="avatar">${
    p.photo?`<img referrerpolicy="no-referrer"
      src="${esc(p.photo)}" alt="">`:
    esc([...p.name][0]||'?')
  }</div>`;
}

function card(c,attrs='',extra='') {
  if(!c) return '<span class="card blank"></span>';

  const four=pref('four')==='1';

  const color=four&&c.s==='d'?'four-d':
    four&&c.s==='c'?'four-c':
    ['h','d'].includes(c.s)?'red':'';

  return `<span data-face="${c.r}${c.s}" class="card ${color} ${extra}" ${attrs}>
    <span>${ranks[c.r]||c.r}</span>
    <span>${suits[c.s]}</span>
  </span>`;
}

function cards(list) {
  return list.map(c=>card(c)).join('');
}

function send(event,data={}) {
  if(!socket?.connected) {
    toast('Нет соединения');
    return Promise.resolve(false);
  }

  return new Promise(resolve=>{
    socket.timeout(6000).emit(event,data,(err,res)=>{
      if(err||!res?.ok) {
        toast(res?.error||'Сервер не ответил');
        resolve(false);
      } else {
        if(event==='join'&&res.buyIn){
          if(res.available<res.buyIn){
            toast('Нужно '+res.buyIn+' фишек. Доступно '+res.available);
            return resolve(false);
          }
          if(!confirm((res.game==='blackjack'?'Блэкджек · '+bj47.dealer(res)+'. ':res.pointValue?'Ананас · фишек за очко: '+res.pointValue+'. ':'Холдем. ')+'Взять за стол '+res.buyIn+' виртуальных фишек из '+res.available+'? Остаток вернётся при выходе.'))
            return resolve(false);
          return resolve(send('join',{...data,acceptTable:res.table,acceptStack:res.buyIn}));
        }
        if(res.pending) {
          awaitingLeave=true;
          toast('Вы покинете комнату после раздачи');
        }
        resolve(true);
      }
    });
  });
}

async function move(data) {
  if(busy||!state||state.turnId!==me.id) return;

  busy=true;

  await send('action',{
    ...data,
    version:state.version,
    code:state.code
  });

  busy=false;
}

function originalHeader() {
  if(state) {
    return `<header class="header">
      ${btn('‹ Выйти','leave','small')}
      <b>${esc(state.settings.title)}</b>
      ${btn('#'+state.code+' ↗','share','small')}
    </header>`;
  }

  return `<header class="header">
    <div class="brand">🍍 ANANAS<small>POKER CLUB</small></div>
    ${btn('⚙','preferences','small')}
  </header>`;
}

function originalHome() {
  const bj=game==='blackjack';
  const hold=game==='holdem';

  return `<div class="home stack">
    <div class="glass profile row">
      ${avatar(me)}
      <div>
        <b>${esc(me.name)}</b>
        <div class="positive muted">● В сети</div>
      </div>
    </div>

    <div class="tabs">
      <button data-action="pineapple"
        class="${game==='pineapple'?'selected':''}">🍍 Ананас</button>
      <button data-action="holdem"
        class="${hold?'selected':''}">♠ Холдем</button>
    </div>

    <div class="hero glass">
      <div class="hero-cards">
        ${card({r:14,s:'s'})}
        ${!hold?card({r:13,s:'d'}):''}
        ${card({r:hold?14:12,s:'h'})}
      </div>
      <h1>${bj?'Блэкджек':hold?"Texas Hold'em":'Pineapple OFC'}</h1>
      <div class="muted">
        ${hold?'2–10 игроков · No Limit':'2–3 игрока · Китайский покер'}
      </div>
    </div>

    ${btn('＋ Создать комнату','create-screen','primary big')}

    <div class="glass pad row">
      <input id="code" placeholder="Код"
        inputmode="numeric" maxlength="4">
      ${btn('Войти','join')}
    </div>

    ${btn('Правила игры','rules')}

    <div class="muted center">ANANAS 2.0 · Multiplayer</div>
  </div>`;
}

function input(name,title,value,min,max) {
  return `<label>${title}
    <input type="number" name="${name}" value="${value}"
      min="${min}" max="${max}" required>
  </label>`;
}

function checkbox(name,title,checked=true) {
  return `<label class="check">
    ${title}
    <input type="checkbox" name="${name}" ${checked?'checked':''}>
  </label>`;
}

function createScreen() {
  const bj=game==='blackjack';
  const hold=game==='holdem';

  return `<div class="home glass pad stack">
    <div class="row between">
      <h2>${walletMode?'Игра на балансе':'Новая комната'}</h2>
      ${btn('Назад','home','small')}
    </div>

    <div class="muted">
      ${bj?(walletMode?'Блэкджек · Виртуальные фишки с баланса. Только живые игроки и системный дилер.':'Блэкджек · Тренировочные фишки'):walletMode?(hold?'Холдем · Только живые игроки, без докупок.':'Ананас · Проиграть можно только фишки за столом. При нехватке фишек выигрыш делится пропорционально очкам.'):hold?"Texas Hold'em":'Китайский покер'}
    </div>

    <form id="creator" class="form">
      <label>Название
        <input name="title" maxlength="32" value="Стол друзей">
      </label>

      ${input('max','Количество мест',bj?4:hold?6:3,2,bj?6:hold?10:3)}

      ${!bj&&!hold&&walletMode?input('stack','Вход с баланса',1000,10,10000000)+
        input('pointValue','Фишек за одно очко',1,1,100000):''}
      ${hold?`
        <div class="tabs">
          <button type="button" data-action="quick">Быстрая</button>
          <button type="button" data-action="classic">Классика</button>
          <button type="button" data-action="deep">Deep</button>
        </div>

        ${input('stack',walletMode?'Вход с баланса':'Начальный стек',1000,10,10000000)}

        <div class="grid2">
          ${input('sb','Малый блайнд',5,1,100000)}
          ${input('bb','Большой блайнд',10,1,200000)}
        </div>

        ${input('ante','Анте',0,0,100000)}
        ${walletMode?'':checkbox('rebuy','Разрешить докупку при нулевом стеке')}
      `:bj?bj47.options():checkbox('royalties','Учитывать роялти')}

      <details open>
        <summary>Время и раздачи</summary>
        <div class="form">
          ${input('timer','Время хода, секунд',30,0,120)}
          <div class="muted">0 — без ограничения для подключённых игроков</div>
          ${input('delay','Пауза между раздачами',5,2,30)}
          ${checkbox('auto','Автоматическая следующая раздача')}
        </div>
      </details>

      <button class="btn primary big" type="submit">
        Создать комнату
      </button>
    </form>
  </div>`;
}

function originalPreferences() {
  return `<div class="home glass pad stack">
    <h2>Оформление и управление</h2>

    <label>Цвет стола
      <select id="theme">
        ${Object.keys(themes).map((x,i)=>
          `<option value="${x}" ${pref('theme','emerald')===x?'selected':''}>
          ${['Изумрудный','Королевский синий','Фиолетовый',
             'Бордовый','Графитовый'][i]}</option>`
        ).join('')}
      </select>
    </label>

    ${checkbox('four','Четырёхцветная колода',pref('four')==='1')}
    ${checkbox('vibration','Виброотклик',pref('vibration','1')==='1')}

    <div class="cards">
      ${cards(['s','h','c','d'].map(s=>({r:14,s})))}
    </div>

    ${btn('Готово','home','primary')}
  </div>`;
}

function rules() {
  if(game==='blackjack')return bj47.rules();
  return `<div class="home glass pad stack">
    <h2>${game==='holdem'?"Texas Hold'em":'Pineapple OFC'}</h2>

    ${game==='holdem'?`
      <p>Каждый игрок получает две закрытые карты.
      На стол последовательно выкладываются пять общих карт.</p>

      <p>Ваша задача — собрать лучшую комбинацию из пяти
      карт, используя любые карты из семи доступных.</p>

      <p>Раунды торговли: префлоп, флоп, тёрн и ривер.
      Можно сделать чек, колл, фолд или повысить ставку.</p>

      <p>Кнопка повышения показывает общую ставку игрока
      на текущей улице, а не сумму дополнительных фишек.</p>
    `:`
      <p>Расположите 13 карт в трёх линиях: 3 сверху,
      5 в середине и 5 снизу.</p>

      <p>Сначала выкладываются пять карт.
      Затем четыре раза выдаются по три карты:
      две нужно выложить, одна отправляется в сброс.</p>

      <p>Нижняя линия должна быть не слабее средней,
      средняя — не слабее верхней.</p>

      <p>За каждую выигранную линию начисляется очко.
      За победу во всех трёх линиях — ещё три очка.</p>

      <p>Нажмите на карту и ряд или перетащите карту.</p>
      <h3>Прогрессивная фантазия</h3>
      <p>Без фола пара дам в верхнем ряду даёт 14 карт на следующую раздачу, короли — 15, тузы — 16, тройка — 17.</p>
      <p>Разложите 13 карт за один ход. Остальные уйдут в сброс. Соперники увидят раскладку при вскрытии. Для удержания соберите тройку сверху или каре и сильнее снизу без фола. Следующая фантазия даст 14 карт.</p>
    `}

    ${btn('Понятно','home','primary')}
  </div>`;
}

function lobby() {
  const s=state.settings;

  return `<div class="home stack">
    <div class="glass pad center">
      <div class="muted">Код комнаты</div>
      <div class="code">${state.code}</div>
      ${btn('Пригласить друзей','share','primary')}
    </div>

    <div class="glass pad">
      <h3>${s.game==='blackjack'?'Блэкджек · '+bj47.dealer(s):s.game==='holdem'?"Texas Hold'em":'Pineapple OFC'}</h3>

      ${s.game==='blackjack'?'<span class="tag">Стек '+s.stack+' · Ставка '+s.minBet+'</span>':''}
      ${s.pointValue?`<span class="tag">Вход · ${s.stack}</span><span class="tag">Фишек за очко · ${s.pointValue}</span>`:''}
      <span class="tag">До ${s.max} игроков</span>
      <span class="tag">${s.timer?s.timer+' сек':'Без таймера'}</span>

      ${s.game==='holdem'?`
        <span class="tag">Стек ${s.stack}</span>
        <span class="tag">Блайнды ${s.sb}/${s.bb}</span>
        <span class="tag">Анте ${s.ante}</span>
      `:''}
    </div>

    ${state.players.map(p=>`
      <div class="row player-row">
        ${avatar(p)}
        <b class="grow">${esc(p.name)}</b>
        ${p.id===state.host?'👑':''}
        <span class="${p.online?'positive':'negative'}">●</span>
      </div>
    `).join('')}

    ${state.host===me.id?
      btn('Начать игру','start','primary big',
        state.players.length<2&&s.variant!=='dealer'?'disabled':''):
      '<div class="center muted">Ожидаем начала игры</div>'}
  </div>`;
}

function seat(p,mine=false) {
  const roles=[
    p.id===state.buttonId?'D':'',
    p.id===state.sbId?'SB':'',
    p.id===state.bbId?'BB':''
  ].filter(Boolean).join(' · ');

  return `<div class="seat
    ${p.fold?'folded':''}
    ${state.turnId===p.id?'active':''}">
    ${avatar(p)}
    <div class="name">${esc(p.name)} ${p.online?'':'○'}</div>
    <div class="balance">${p.stack}</div>
    <div class="muted">${roles}</div>

    <div class="cards ${mine?'':'small-cards'}">
      ${p.cards?.length?cards(p.cards):
        !p.fold&&p.count?
        '<span class="card back"></span>'.repeat(p.count):''}
    </div>

    ${p.bet&&state.phase==='playing'?
      `<div class="tag">${p.bet}</div>`:''}

    <div class="muted">${esc(p.last)}</div>
  </div>`;
}

function originalHoldemTable() {
  const mine=state.players.find(p=>p.id===me.id);
  const other=state.players.filter(p=>p.id!==me.id);

  return `<div class="table">
    <div class="opponents">
      ${other.map(p=>seat(p)).join('')}
    </div>

    <div class="community">
      <div class="muted">
        ${['Префлоп','Флоп','Тёрн','Ривер'][state.street]}
      </div>

      <div class="pot">Банк ${state.pot}</div>

      <div class="cards">
        ${cards(state.board)}
        ${'<span class="card blank"></span>'.repeat(5-state.board.length)}
      </div>

      <div class="muted">
        Блайнды ${state.settings.sb}/${state.settings.bb}
        · №${state.handNo}
      </div>
    </div>

    ${seat(mine,true)}
  </div>`;
}

function originalHoldemControls() {
  const p=state.players.find(x=>x.id===me.id);

  if(state.turnId!==me.id) {
    const current=state.players.find(x=>x.id===state.turnId);

    return `<div class="center">
      ${p.fold?'Вы сбросили карты':
        !p.stack?'Олл-ин':'Ходит '+esc(current?.name)}
    </div>`;
  }

  const max=p.stack+p.bet;
  const min=Math.min(max,state.price+state.minRaise);

  return `
    <div class="turn45 row between">
      <b>Ваш ход</b>
      <span class="timer" data-timer></span>
    </div>

    ${state.canRaise?`
      <div class="actions">
        ${[.33,.5,.75,1].map((v,i)=>
          btn(['⅓','½','¾','Банк'][i],'fraction',
            'small',`data-fraction="${v}"`)
        ).join('')}
      </div>

      <div class="raise45"><input id="raiseSlider" type="range"
        min="${min}" step="5" max="${min+5*Math.ceil((max-min)/5)}" value="${min}" aria-label="Ставка с шагом 5" aria-valuetext="${min}">

      <div class="row">
        <input id="raiseAmount" type="number"
          min="${min}" max="${max}" value="${min}">
        ${btn('Олл-ин','allin','small')}
      </div></div>
    `:''}

    <div class="actions">
      ${btn('Фолд','fold','red')}

      ${state.call?
        btn('Колл '+Math.min(state.call,p.stack),'call'):
        btn('Чек','check')}

      ${state.canRaise?
        btn(state.price?'Рейз':'Бет','raise','green'):''}
    </div>
  `;
}

const lines=['top','middle','bottom'];
const caps={top:3,middle:5,bottom:5};

function need46(p){return p.fantasy?13:state.street===0?5:2}
function foul46(p){
  const values=lines.map(l=>{
    const row=p.board[l].concat(placed.filter(m=>m.line===l).map(m=>p.cards[m.i]));
    if(row.length!==caps[l])return null;
    return evaluate23(row);
  });
  return values.some((v,i)=>v&&values.slice(0,i).some(u=>u&&compare23(u,v)>0));
}
function pineappleBoard(p,mine) {
  return `<div data-seat="${esc(p.id)}" class="ofc-board ${mine?'':'small-cards'}">
    <div class="row">
      <b>${isBot23(p.id)?'🤖 ':''}${esc(p.name)}</b>
      ${p.fantasy?`<span class="star46" title="Фантазия">★${p.fantasy}</span>`:''}
      <span>${p.score>0?'+':''}${p.score}</span>
      ${state.settings.pointValue?`<span class="tag">${p.stack} фиш.</span>`:''}
      ${state.turnId===p.id?'●':''}
    </div>

    ${lines.map(l=>{
      const list=p.board[l];
      const additions=mine?
        placed.filter(x=>x.line===l):[];

      return `<button type="button"
              class="line ${mine&&selected!==null?'armed':''}"
        ${mine?`data-action="line" data-line="${l}"`:''}>

        ${cards(list)}

        ${additions.map(x=>
          card(p.cards[x.i],`data-undo="${x.i}"`,'pending')
        ).join('')}

        ${'<span class="card blank"></span>'.repeat(
          Math.max(0,caps[l]-list.length-additions.length)
        )}
      </button>`;
    }).join('')}
  </div>`;
}

function pineappleTable() {
  const mine=state.players.find(x=>x.id===me.id);

  return `<div class="ofc-table">
    <div class="round44">№${state.handNo} · ${mine.fantasy?`★ Фантазия · ${mine.fantasy} карт`:`Улица ${state.street+1}/5`}
      ${!mine.fantasy&&mine.discards?.length?`<span>Сброс · ${mine.discards.map(c=>(ranks[c.r]||c.r)+suits[c.s]).join(' ')}</span>`:''}
    </div>

    <div class="ofc-opponents">
      ${state.players.filter(x=>x.id!==me.id)
        .map(p=>pineappleBoard(p,false)).join('')}
    </div>

    ${pineappleBoard(mine,true)}


  </div>`;
}

function pineappleControls() {
  const mine=state.players.find(x=>x.id===me.id);

  if(state.turnId!==me.id) {
    const p=state.players.find(x=>x.id===state.turnId);

    return `<div class="center waiting44">
      ${p?.fantasy?"★ Фантазия":"Ходит"} ${esc(p?.name)} · <span data-timer></span>
    </div>`;
  }

  const need=need46(mine);

  return `
    <div class="row between place44">
      <b>${foul46(mine)?"⚠ Фол":mine.fantasy?"★ Фантазия":"Расставьте"} ${placed.length}/${need}</b>
      <span class="timer" data-timer></span>
    </div>

    <div class="cards ${mine.fantasy?'fantasy46':''}">
      ${mine.cards.map((c,i)=>
        placed.some(x=>x.i===i)?
          '<span class="card blank"></span>':
          card(c,`data-action="pick" data-index="${i}"`,
            selected===i?'chosen':'')
      ).join('')}
    </div>

    <div class="actions">
      ${btn('Вернуть','reset')}
      ${btn(mine.fantasy?'Готово · сброс '+(mine.fantasy-13):'Готово','submit','primary',
        placed.length!==need?'disabled':'')}
    </div>
  `;
}

function results() {
  const hold=state.settings.game==='holdem';
  const mine=state.players.find(x=>x.id===me.id);

  return `
    <h3>Итоги раздачи</h3>
    ${state.settings.game==='blackjack'?bj47.reason(mine):''}
    ${state.result.cancelled?'<div class="center">Не хватило ставок. Фишки возвращены.</div>':''}

    ${state.result.winners.map(x=>`
      <div class="player-row">
        <div class="row between">
          <b>${esc(x.name)}</b>
          <b class="${x.amount>=0?'positive':'negative'}">
            ${x.amount>0?'+':''}${x.amount}${x.chips!=null?' очк. · '+signed22(x.chips)+' фиш.':''}
          </b>
        </div>

        <div class="muted">${esc(x.label)}</div>
      </div>
    `).join('')}

    ${state.nextAt?
      '<div class="muted center" data-next></div>':''}

    ${hold&&mine.stack===0&&state.settings.rebuy?
      btn('Докупить '+state.settings.stack,'rebuy','green'):''}

    ${state.settings.pointValue&&state.players.some(p=>p.stack===0)?
      '<div class="muted">Участнику без фишек нужно выйти. Для продолжения за столом должны остаться хотя бы двое.</div>':
      state.host===me.id?
      btn('Новая раздача','start','primary'):''}
  `;
}

function table() {
  const hold=state.settings.game==='holdem';

  return `<div class="table-layout">

    ${state.settings.game==='blackjack'?bj47.table():hold?holdemTable():pineappleTable()}

    <div class="glass dock stack">

      ${state.phase==='result'?results():
        state.settings.game==='blackjack'?bj47.controls():hold?holdemControls():pineappleControls()}

      ${awaitingLeave?'<div class="muted center">Выход после завершения раздачи</div>':''}

    </div>
  </div>`;
}

function immediate48(){
  if(!state)return;
  const r=state;
  const dialog=document.createElement('dialog');
  dialog.className='club24 exit48';
  dialog.innerHTML=`<h3>Выйти из игры?</h3>
    <p>Текущая раздача не попадёт в вашу статистику и рейтинг. Ранее завершённые раздачи сохранятся.</p>
    ${r.settings.wallet?'<p>Уже поставленные фишки останутся в игре до расчёта. Итог отобразится в истории баланса.</p>':''}
    <div class="actions"><button class="btn" id="stay48">Остаться</button><button class="btn red" id="now48">Выйти сразу</button></div>`;
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.querySelector('#stay48').onclick=()=>dialog.close();
  dialog.querySelector('#now48').onclick=async()=>{
    dialog.close();
    if(state?.code===r.code)await send('leave:now',{code:r.code,handNo:r.handNo});
  };
  dialog.showModal();
}


function render() {
  if(!me) {
    app.innerHTML=`<div class="home glass pad center">
      <h1>🍍 ANANAS</h1>
      <p class="muted">Подключение к серверу…</p>
    </div>`;
    return;
  }

  let content='';

  if(state) {
    content=state.phase==='lobby'?lobby():table();
  } else if(screen==='slots')content=reels48.screenHTML();
  else if(screen==='create') content=createScreen();
  else if(screen==='preferences') content=preferences();
  else if(screen==='rules') content=rules();
  else content=home();

  const before45=play45.snapshot();
  app.classList.toggle('playing44',!!state&&state.phase!=='lobby');
  app.classList.toggle('pine44',state?.settings.game==='pineapple');
  app.classList.toggle('result44',state?.phase==='result');
  app.innerHTML=(!state&&screen==='slots'?'':header())+
    (!online?'<div class="offline">Переподключение…</div>':'')+
    content;
  if(state?.reconnect?.length&&online){const note=document.createElement('div');note.className='grace48';app.append(note)}
  if(!state&&screen==='slots'&&online)reels48.mount();else reels48.reset();
  play45.update(before45);

  tick();
}

function tick() {
  const now=Date.now()+offset;
  const grace=document.querySelector('.grace48');
  if(grace&&state?.reconnect?.length)grace.textContent=state.reconnect.map(p=>p.name+' · переподключение '+Math.max(0,Math.ceil((p.until-now)/1000))+' с').join(' / ');

  document.querySelectorAll('[data-timer]').forEach(el=>{
    el.textContent=state?.deadline?
      Math.max(0,Math.ceil((state.deadline-now)/1000))+' с':'∞';
  });

  document.querySelectorAll('[data-next]').forEach(el=>{
    el.textContent='Следующая раздача через '+
      Math.max(0,Math.ceil((state.nextAt-now)/1000))+' с';
  });
}

setInterval(tick,500);

function share(){ club24.open('invite'); }

document.addEventListener('click',async e=>{
  const undo=e.target.closest('[data-undo]');

  if(undo) {
    placed=placed.filter(x=>x.i!==Number(undo.dataset.undo));
    render();
    return;
  }

  const el=e.target.closest('[data-action]');
  if(!el) return;

  const action=el.dataset.action;

  haptic();

  switch(action) {
    case 'home':
      screen='home';
      render();
      break;

    case 'slots':screen='slots';render();break;
    case 'holdem':
    case 'blackjack':
    case 'pineapple':
      game=action;
      render();
      break;

    case 'wallet-screen':
    case 'create-screen':
      walletMode=action==='wallet-screen';
      screen='create';
      render();
      break;

    case 'preferences':
    case 'rules':
      screen=action;
      render();
      break;

    case 'quick':
    case 'classic':
    case 'deep': {
      const values={
        quick:[500,5,10,15],
        classic:[1000,5,10,30],
        deep:[5000,10,20,45]
      }[action];

      ['stack','sb','bb','timer'].forEach((name,i)=>{
        document.querySelector(`[name="${name}"]`).value=values[i];
      });

      break;
    }

    case 'join': {
      const code=document.getElementById('code').value.trim();

      if(!/^\d{4}$/.test(code)) {
        toast('Введите четыре цифры');
        break;
      }

      await send('join',{code});
      break;
    }

    case 'start':
      await send('start');
      break;

    case 'leave':
      if(state?.phase==='playing')immediate48();else await send('leave');
      break;

    case 'share':
      await share();
      break;

    case 'rebuy':
      await send('rebuy');
      break;

    case 'fold':
    case 'check':
    case 'call':
      await move({type:action});
      break;

    case 'raise':
      await move({
        type:'raise',
        amount:Number(document.getElementById('raiseAmount').value)
      });
      break;

    case 'fraction':
    case 'allin': {
      const input=document.getElementById('raiseAmount');
      const slider=document.getElementById('raiseSlider');

      const value=action==='allin'?Number(input.max):
        state.price+Math.round(
          (state.pot+state.call)*Number(el.dataset.fraction)
        );

      input.value=Math.min(Number(input.max),
        Math.max(Number(input.min),value));

      syncBet46(input,slider);
      break;
    }

    case 'emoji':
      await send('emoji',{e:el.dataset.e});
      break;

    case 'pick':
      selected=selected===Number(el.dataset.index)?
        null:Number(el.dataset.index);
      render();
      break;

    case 'line': {
      if(selected===null||state.turnId!==me.id) break;

      const p=state.players.find(x=>x.id===me.id);
      const line=el.dataset.line;
      const need=need46(p);

      if(placed.length>=need) {
        toast('Нажмите «Готово»');
        break;
      }

      if(p.board[line].length+
        placed.filter(x=>x.line===line).length>=caps[line]) {
        toast('Ряд заполнен');
        break;
      }

      placed.push({i:selected,line});
      selected=null;
      render();
      break;
    }

    case 'reset':
      placed=[];
      selected=null;
      render();
      break;

    case 'submit':
      await move({moves:placed});
      break;
  }
});

document.addEventListener('submit',async e=>{
  if(e.target.id!=='creator') return;

  e.preventDefault();

  const form=new FormData(e.target);
  const data=Object.fromEntries(form.entries());

  data.game=game;
  data.wallet=walletMode;
  if(data.wallet&&Number(data.pointValue)>Number(data.stack)){
    toast('Цена очка не может превышать сумму входа');
    return;
  }
  if(data.wallet&&!confirm('Взять за стол '+data.stack+' виртуальных фишек с баланса?'+(data.pointValue?' Фишек за очко: '+data.pointValue:''))) return;
  data.approval=form.has('approval');

  for(const k of ['auto','rebuy','royalties'])
    data[k]=form.has(k);

  await send('create',data);
});

function syncBet46(input,slider){
  slider.value=input.value===input.max?slider.max:input.value;
  slider.setAttribute('aria-valuetext',input.value);
}
document.addEventListener('input',e=>{
  const t=e.target;

  if(t.id==='code')
    t.value=t.value.replace(/\D/g,'').slice(0,4);

  if(t.id==='raiseSlider'){
    const input=document.getElementById('raiseAmount');
    input.value=Math.min(Number(input.max),Number(t.value));
    t.setAttribute('aria-valuetext',input.value);
  }
  if(t.id==='raiseAmount')syncBet46(t,document.getElementById('raiseSlider'));
});

document.addEventListener('change',e=>{
  const t=e.target;

  if(t.id==='theme') {
    save('theme',t.value);
    setTheme(t.value);
  }

  if(['four','vibration'].includes(t.name)) {
    save(t.name,t.checked?'1':'0');
    render();
  }
});

async function boot() {
  render();

  try {
    config=await fetch('/config').then(r=>r.json());

    if(!config.local&&!tg?.initData) {
      app.innerHTML=`<div class="home glass pad center">
        <h1>🍍 ANANAS</h1>
        <p>Откройте приложение через Telegram.</p>
      </div>`;
      return;
    }

    socket=io({
      auth:{
        initData:tg?.initData||'',
        dev:qs.get('dev')||'1'
      }
    });

    socket.on('connect',()=>{
      online=true;
      render();
    });

    socket.on('hello',user=>{
      club24.close();
      me=user;
      state=null;
      busy=false;
      render();

      const match=/^(\d{4})(?:_([a-f0-9]{32}))?$/.exec(invite);
      if(match) {
        const code=match[1];
        joinToken24=match[2];
        invite='';
        joinCode22=code;
        pane22='password';
        paneRender22();
      }
    });

    socket.on('state',s=>{
      const sig=s.settings.game==='pineapple'
        ?JSON.stringify([s.code,s.handNo,s.phase,s.street,s.turnId,s.players.find(p=>p.id===me.id)?.cards])
        :s.code+':'+s.version;

      if(activeVersion!==sig) {
        selected=null;
        placed=[];
        activeVersion=sig;
      }

      const turn=s.turnId===me.id&&state?.turnId!==me.id;

      state=s;
      club24.refresh();
      game=s.settings.game;
      offset=s.now-Date.now();

      if(turn) haptic();

      render();
    });

    socket.on('credited',club24.credited);
    socket.on('rating:reset',()=>toast('Ваш рейтинг обнулён'));
    socket.on('chat',club24.receive);
    socket.on('left',()=>{
      club24.close();
      state=null;
      awaitingLeave=false;
      screen='home';
      selected=null;
      placed=[];
      render();
    });

    socket.on('emoji',d=>toast(d.name+' '+d.e));

    socket.on('disconnect',()=>{
      online=false;
      busy=false;
      render();
    });

    socket.on('connect_error',e=>{
      toast(e.message);
    });

  } catch {
    toast('Не удалось подключиться к серверу');
  }
}



// ANANAS_UI_21

const theme21 = {
  emerald:{
    name:'Изумруд',
    colors:['#19785e','#073a30']
  },
  blue:{
    name:'Royal Blue',
    colors:['#345da0','#102b57']
  },
  purple:{
    name:'Аметист',
    colors:['#68419b','#30184f']
  },
  wine:{
    name:'Бургундия',
    colors:['#9c3e55','#461525']
  },
  black:{
    name:'Графит',
    colors:['#424754','#161923']
  },
  ocean:{
    name:'Океан',
    colors:['#16889a','#073749']
  },
  ruby:{
    name:'Рубин',
    colors:['#b23a47','#521321']
  },
  sunset:{
    name:'Закат',
    colors:['#a95d37','#4d241d']
  },
  space:{
    name:'Космос',
    colors:['#454786','#131637']
  },
  ananas:{
    name:'Ananas',
    colors:['#5e8a43','#173f2d']
  }
};

const backs21 = {
  blue:['Синий','#5468de','#23348a'],
  red:['Красный','#e25969','#96213c'],
  purple:['Фиолетовый','#aa73ee','#572594'],
  green:['Зелёный','#32c496','#09644d'],
  black:['Чёрный','#51586a','#151925'],
  gold:['Золотой','#dbb04d','#936321']
};

for(const [id,t] of Object.entries(theme21)){
  themes[id]=t.colors;
}

function applyAppearance21(){

  setTheme(pref('theme','emerald'));

  const back=backs21[pref('back21','blue')]||backs21.blue;

  document.documentElement.style.setProperty('--back1',back[1]);
  document.documentElement.style.setProperty('--back2',back[2]);

  document.body.classList.toggle(
    'no-motion21',
    pref('motion21','1')==='0'
  );
}

applyAppearance21();

function icon21(name){

  const paths={
    settings:`
      <circle cx="12" cy="12" r="3"/>
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3
      M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>
      <circle cx="12" cy="12" r="7"/>
    `,

    plus:`
      <path d="M12 5v14M5 12h14"/>
    `,

    book:`
      <path d="M12 6C8 3 5 3 2 4v15c4-1 7-1 10 2
      3-3 6-3 10-2V4c-3-1-6-1-10 2v15"/>
    `,

    palette:`
      <path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0
      1-3c-1-2 0-4 2-4h2c3 0 4-2 3-5a9 9 0 0 0-9-6Z"/>
      <circle cx="7" cy="10" r="1"/>
      <circle cx="11" cy="7" r="1"/>
      <circle cx="16" cy="8" r="1"/>
    `,

    arrow:`
      <path d="M5 12h14M13 6l6 6-6 6"/>
    `,

    share:`
      <path d="M12 3v12M7 8l5-5 5 5
      M5 12H3v9h18v-9h-2"/>
    `,

    back:`
      <path d="M15 5l-7 7 7 7"/>
    `,

    people:`
      <circle cx="9" cy="8" r="3"/>
      <path d="M3 20v-2a6 6 0 0 1 12 0v2"/>
      <circle cx="17" cy="8" r="2"/>
      <path d="M17 14a4 4 0 0 1 4 4v2"/>
    `
  };

  return `<span class="icon21">
    <svg viewBox="0 0 24 24"
         fill="none"
         stroke="currentColor"
         stroke-width="1.8"
         stroke-linecap="round"
         stroke-linejoin="round">
      ${paths[name]||''}
    </svg>
  </span>`;
}

function header(){

  if(state){
    return `<header class="table-top21">

      ${btn(state.phase==='playing'?'Выйти':icon21('back'),'leave',state.phase==='playing'?'small exitbutton48':'icon-button',
        'aria-label="Выйти"')}

      <div class="room-title21">
        <b>${esc(state.settings.title)}</b>
        <small>
          ${state.settings.game==='blackjack'?'Блэкджек · '+bj47.dealer(state.settings):state.settings.game==='holdem'?
            "Texas Hold'em":
            'Pineapple OFC'}
          · #${state.code}
        </small>
      </div>

      ${btn(icon21('share'),'share','icon-button',
        'aria-label="Пригласить"')}
      ${me.admin?'<button class="btn small owner44" data-club="owner">Админка</button>':''}

    </header>`;
  }

  return `<header class="header">

    <div class="brand21">

      <button type="button" class="logo21" id="fruit44" aria-label="Ананас">🍍</button>

      <div class="wordmark">
        ANANAS
        <small>POKER CLUB</small>
      </div>

    </div>

    ${me.admin?'<button class="btn small owner44" data-club="owner">Админка</button>':''}
    ${btn(icon21('settings'),'preferences','icon-button',
      'aria-label="Настройки"')}

  </header>`;
}

function home(){
  const bj=game==='blackjack';

  const hold=game==='holdem';

  return `<div class="home21">

    <div class="home-main21">

      <div class="glass profile21">

        ${avatar(me)}

        <div class="grow">
          <div class="profile-name">${esc(me.name)}</div>

          <div class="profile-status">
            <span class="online-dot"></span>
            ${online?'В сети':'Подключение'}
          </div>
        </div>

        <button class="btn small" data-club="profile">Профиль</button>
        <span class="version21">v2.1</span>

      </div>

      <div class="tabs">

        <button data-action="pineapple"
          class="${game==='pineapple'?'selected':''}">
          🍍 Ананас
        </button>

        <button data-action="holdem"
          class="${hold?'selected':''}">
          ♠ Холдем
        </button>
        <button data-action="blackjack" class="${bj?'selected':''}">♦ Блэкджек</button>
        <button data-action="slots">🎰 Слоты</button>

      </div>

      <div class="glass showcase21 ${bj?'black47':hold?'hold':'pine'}">

        <div class="game-badge21">
          <span class="online-dot"></span>
          MULTIPLAYER
        </div>

        <div class="floating-cards21">
          ${card({r:14,s:'s'})}

          ${bj?card({r:13,s:'h'}):hold?
            card({r:14,s:'h'}):
            card({r:13,s:'d'})+card({r:12,s:'h'})}
        </div>

        <h1>${bj?'Блэкджек':hold?"Texas Hold'em":'Pineapple OFC'}</h1>

        <div class="game-description21">

          ${bj?'1–6 игроков · Дилер или дуэль':hold?
            '2–10 игроков · No Limit':
            '2–3 игрока · Китайский покер'}

        </div>

      </div>

    </div>

    <div class="home-side21">

      ${btn(
        icon21('plus')+' Создать комнату',
        'create-screen',
        'primary big'
      )}

      <div class="glass join21">

        <input id="code"
          autocomplete="off"
          maxlength="4"
          inputmode="numeric"
          placeholder="Код комнаты">

        ${btn('Войти '+icon21('arrow'),'join')}

      </div>

      <div class="grid2">

        <button class="glass menu-tile"
          data-action="rules">

          ${icon21('book')}
          <strong>Правила</strong>
          <small>Как играть</small>

        </button>

        <button class="glass menu-tile"
          data-action="preferences">

          ${icon21('palette')}
          <strong>Оформление</strong>
          <small>Карты и стол</small>

        </button>

      </div>

      <div class="glass pad">

        <div class="row">

          ${icon21('people')}

          <div>
            <b>Играйте с друзьями</b>

            <div class="muted">
              Создайте стол и отправьте приглашение
              прямо в Telegram.
            </div>
          </div>

        </div>

      </div>

      <div class="footer21">
        ANANAS · LIQUID EDITION
      </div>

    </div>

  </div>`;
}

function preferences(){

  const current=pref('theme','emerald');
  const back=pref('back21','blue');

  return `<div class="home stack">

    <div class="glass pad stack">

      <div class="row between">

        <h2>Оформление</h2>

        ${btn('Готово','home','small primary')}

      </div>

      <div class="section-title">
        Оформление игрового стола
      </div>

      <div class="preference-themes21">

        ${Object.entries(theme21).map(([id,t])=>`

          <button class="theme-choice21
            ${current===id?'selected21':''}"
            data-theme21="${id}">

            <span class="theme-preview21"
              style="--preview1:${t.colors[0]};
                     --preview2:${t.colors[1]}">
            </span>

            ${t.name}

          </button>

        `).join('')}

      </div>

    </div>

    <div class="glass pad stack">

      <h3>Рубашки карт</h3>

      <div class="preference-themes21">

        ${Object.entries(backs21).map(([id,b])=>`

          <button class="theme-choice21 back-choice21
            ${back===id?'selected21':''}"
            data-back21="${id}">

            <span class="card back"
              style="--back1:${b[1]};--back2:${b[2]}">
            </span>

            ${b[0]}

          </button>

        `).join('')}

      </div>

      ${checkbox(
        'four',
        'Четырёхцветная колода',
        pref('four')==='1'
      )}

      <div class="cards">

        ${cards(['s','h','c','d'].map(s=>({r:14,s})))}

      </div>

    </div>

    <div class="glass pad stack">

      <h3>Эффекты</h3>

      ${checkbox(
        'motion21',
        'Анимации',
        pref('motion21','1')==='1'
      )}

      ${checkbox(
        'sound21',
        'Звуковые эффекты',
        pref('sound21','1')==='1'
      )}

      ${checkbox(
        'vibration',
        'Виброотклик',
        pref('vibration','1')==='1'
      )}

    </div>

    ${btn('Готово','home','primary big')}

  </div>`;
}

document.addEventListener('click',e=>{

  const theme=e.target.closest('[data-theme21]');

  if(theme){

    save('theme',theme.dataset.theme21);

    applyAppearance21();
    haptic();
    render();

    return;
  }

  const back=e.target.closest('[data-back21]');

  if(back){

    save('back21',back.dataset.back21);

    applyAppearance21();
    haptic();
    render();
  }
});

document.addEventListener('change',e=>{

  const t=e.target;

  if(['motion21','sound21'].includes(t.name)){

    save(t.name,t.checked?'1':'0');

    applyAppearance21();

    if(t.name==='sound21'&&t.checked){
      sound21('tap');
    }

    render();
  }
});

function positions21(count){

  const mobile=window.innerWidth<900;

  const small={

    2:[
      [50,88],[50,10]
    ],

    3:[
      [50,88],[20,20],[80,20]
    ],

    4:[
      [50,88],[12,45],[50,10],[88,45]
    ],

    5:[
      [50,88],[12,62],[25,15],
      [75,15],[88,62]
    ],

    6:[
      [50,88],[12,66],[12,29],
      [50,10],[88,29],[88,66]
    ],

    7:[
      [50,88],[12,69],[11,40],
      [28,13],[72,13],[89,40],[88,69]
    ],

    8:[
      [50,89],[12,72],[11,49],
      [13,25],[50,9],[87,25],
      [89,49],[88,72]
    ],

    9:[
      [50,89],[12,73],[11,51],
      [12,29],[30,10],[70,10],
      [88,29],[89,51],[88,73]
    ],

    10:[
      [50,89],[13,76],[11,56],
      [11,36],[18,16],[50,8],
      [82,16],[89,36],[89,56],[87,76]
    ]
  };

  const large={

    2:[
      [50,89],[50,11]
    ],

    3:[
      [50,89],[20,24],[80,24]
    ],

    4:[
      [50,89],[8,48],[50,10],[92,48]
    ],

    5:[
      [50,89],[10,60],[28,13],
      [72,13],[90,60]
    ],

    6:[
      [50,89],[13,73],[12,25],
      [50,10],[88,25],[87,73]
    ],

    7:[
      [50,89],[20,80],[8,45],
      [30,12],[70,12],[92,45],[80,80]
    ],

    8:[
      [50,89],[20,83],[7,53],
      [17,20],[50,10],[83,20],
      [93,53],[80,83]
    ],

    9:[
      [50,89],[22,84],[8,62],
      [10,30],[32,11],[68,11],
      [90,30],[92,62],[78,84]
    ],

    10:[
      [50,89],[22,84],[8,62],
      [9,32],[25,12],[50,9],
      [75,12],[91,32],[92,62],[78,84]
    ]
  };

  return (mobile?small:large)[count]||
    [[50,88]];
}

function prettyNumber21(value){

  const n=Number(value)||0;

  if(n>=1000000){
    return (n/1000000).toFixed(2)
      .replace(/\.?0+$/,'')+'M';
  }

  if(n>=10000){
    return (n/1000).toFixed(1)
      .replace(/\.0$/,'')+'K';
  }

  return n.toLocaleString('ru-RU');
}

function seat21(p,pos){

  const mine=p.id===me.id;
  const active=p.id===state.turnId;

  const dealer=p.id===state.buttonId;
  const small=p.id===state.sbId;
  const big=p.id===state.bbId;

  const allin=
    p.stack===0&&
    !p.fold&&
    state.phase==='playing';

  const [x,y]=pos;

  let hand='';

  if(!p.fold&&p.cards?.length){

    hand=cards(p.cards);

  }else if(p.count&&!p.fold){

    hand='<span class="card back"></span>'.repeat(p.count);
  }

  const last=p.last||'';

  return `<div data-seat="${esc(p.id)}" class="player21
    ${mine?'me21':''}
    ${active?'active21':''}
    ${p.fold?'folded':''}
    ${!p.online?'offline21':''}"
    style="--x:${x}%;--y:${y}%">

    <div class="avatar-wrap21"
      ${active?'data-ring21="1"':''}>

      ${avatar(p)}

      ${dealer?'<span class="role21">D</span>':''}

      ${small||big?
        `<span class="role21 blind21">
          ${small?'SB':'BB'}
        </span>`:''}

    </div>

    <div class="info21">

      <div class="player-name21">
        ${mine?'Вы':esc(p.name)}
      </div>

      <div class="player-stack21 ${allin?'all-in21':''}">
        ${allin?'ALL-IN':prettyNumber21(p.stack)}
      </div>

    </div>

    ${hand?`<div class="hole21">${hand}</div>`:''}

    ${last&&state.phase==='playing'?
      `<div class="last-action21">${esc(last)}</div>`:''}

  </div>`;
}

function bet21(p,pos){

  if(!p.bet||state.phase!=='playing') return '';

  const [x,y]=pos;

  let bx=50+(x-50)*.69;
  let by=47+(y-47)*.68;

  if(p.id===me.id){
    bx=69;
    by=73;
  }

  if(y<15){
    by=25;
  }

  return `<div data-bet="${esc(p.id)}" class="bet21"
    style="--bx:${bx}%;--by:${by}%">

    <span class="poker-chip21"></span>

    ${prettyNumber21(p.bet)}

  </div>`;
}

function holdemTable(){

  const players=[...state.players];

  const index=players.findIndex(p=>p.id===me.id);

  const list=index>=0?
    [...players.slice(index),...players.slice(0,index)]:
    players;

  const positions=positions21(list.length);

  const stage=[
    'Префлоп',
    'Флоп',
    'Тёрн',
    'Ривер'
  ][state.street]||'Раздача';

  const run=state.phase==='playing';

  const pot=run?state.pot:
    (state.result?.winners||[])
      .reduce((sum,x)=>sum+Number(x.amount||0),0);

  return `<div class="arena21
    ${list.length>=7?'crowded21':''}">

    <div class="felt21"></div>

    ${list.map((p,i)=>
      seat21(p,positions[i]||[50,50])
    ).join('')}

    ${list.map((p,i)=>
      bet21(p,positions[i]||[50,50])
    ).join('')}

    <div class="community21">

      <div class="street21">
        ${run?stage:'Итоги'}
      </div>

      <div class="pot21">

        <span class="poker-chip21"></span>

        ${prettyNumber21(pot)}

      </div>

      <div class="cards">

        ${cards(state.board||[])}

        ${'<span class="card blank"></span>'.repeat(
          Math.max(0,5-(state.board?.length||0))
        )}

      </div>

      <div class="table-caption21">
        ${state.settings.sb}/${state.settings.bb}
        · Раздача №${state.handNo}
      </div>

    </div>

  </div>`;
}

function holdemControls(){

  const turn=state.turnId===me.id;

  const count=state.players.filter(x=>!x.fold).length;

  return `
    <div class="move-label21">

      <span class="${turn?'turn-text21':''}">
        ${turn?'● ВАШ ХОД':'В ИГРЕ'}
      </span>

      <span>
        ${count} из ${state.players.length}
      </span>

    </div>

    ${originalHoldemControls()}
  `;
}

function ring21(){

  if(!state||state.phase!=='playing') return;

  const ring=document.querySelector('[data-ring21]');

  if(!ring) return;

  const left=state.deadline?
    Math.max(0,state.deadline-Date.now()-offset):0;

  const total=Math.max(
    1000,
    (state.settings.timer||8)*1000
  );

  const percent=state.deadline?
    Math.min(100,left/total*100):100;

  ring.style.setProperty('--progress',percent+'%');

  ring.style.setProperty(
    '--timer-color',
    percent<20?'#ff586f':
    percent<45?'#ffc55b':'#57efa9'
  );
}

setInterval(ring21,200);

let audio21=null;

function sound21(type){

  if(pref('sound21','1')!=='1') return;

  try{

    const AC=window.AudioContext||window.webkitAudioContext;

    if(!AC) return;

    if(!audio21) audio21=new AC();

    if(audio21.state==='suspended'){
      audio21.resume().catch(()=>{});
    }

    const tones={

      tap:[520,.045,.035],

      card:[790,.045,.023],

      chips:[1160,.07,.035],

      turn:[740,.16,.055],

      result:[920,.22,.055]

    };

    const [frequency,duration,volume]=tones[type]||tones.tap;

    const oscillator=audio21.createOscillator();
    const gain=audio21.createGain();

    const time=audio21.currentTime;

    oscillator.type='sine';

    oscillator.frequency.setValueAtTime(
      frequency,time
    );

    oscillator.frequency.exponentialRampToValueAtTime(
      frequency*.82,
      time+duration
    );

    gain.gain.setValueAtTime(.0001,time);

    gain.gain.exponentialRampToValueAtTime(
      volume,
      time+.008
    );

    gain.gain.exponentialRampToValueAtTime(
      .0001,
      time+duration
    );

    oscillator.connect(gain);
    gain.connect(audio21.destination);

    oscillator.start(time);
    oscillator.stop(time+duration+.01);

    oscillator.onended=()=>{
      oscillator.disconnect();
      gain.disconnect();
    };

  }catch{}
}

document.addEventListener('pointerdown',e=>{

  const button=e.target.closest('button');

  if(!button||button.disabled) return;

  const action=button.dataset.action;

  if(['raise','call','allin'].includes(action)){
    sound21('chips');
  }else{
    sound21('tap');
  }

},{passive:true});

let previousHand21='';
let previousBoard21=0;
let previousTurn21='';
let previousResult21='';

const observer21=new MutationObserver(()=>{

  if(!state){
    previousHand21='';
    previousBoard21=0;
    previousTurn21='';
    previousResult21='';
    return;
  }

  const hand=state.code+':'+state.handNo;

  if(state.phase==='playing'){

    if(previousHand21!==hand){

      previousHand21=hand;
      previousBoard21=0;

      sound21('card');
    }

    const length=state.board?.length||0;

    if(length>previousBoard21){

      previousBoard21=length;

      sound21('card');
    }

    const turn=hand+':'+state.version+':'+state.turnId;

    if(
      state.turnId===me?.id&&
      previousTurn21!==turn
    ){
      sound21('turn');
    }

    previousTurn21=turn;

  }else if(state.phase==='result'){

    if(previousResult21!==hand){

      previousResult21=hand;
      sound21('result');
    }
  }

  ring21();
});

observer21.observe(app,{
  childList:true
});

let desktop21=window.innerWidth>=900;

window.addEventListener('resize',()=>{

  const current=window.innerWidth>=900;

  if(current!==desktop21){

    desktop21=current;

    if(state&&state.phase!=='lobby'){
      render();
    }
  }
});

document.addEventListener('keydown',e=>{

  if(e.key==='Enter'&&e.target.id==='code'){

    app.querySelector('[data-action="join"]')?.click();
  }
});

// END ANANAS JS




// ANANAS_CLIENT_22

const oldCreate22=createScreen;
const oldTable22=table;
const oldLobby22=lobby;
const oldResults22=results;
const oldRender22=render;
const oldHome22=home;

let pane22='';
let joinCode22='',joinToken24;
let noticeSocket22=null;

home=function(){
  return oldHome22()
    .replace('v2.1','v2.2')
    .replace('LIQUID EDITION','ROOM MANAGEMENT');
};

function management22(){
  return state?.management||null;
}

function host22(){
  return !!state&&state.host===me.id;
}

function button22(text,action,extra='',attrs=''){
  return `<button type="button"
    class="btn ${extra}"
    data-a22="${action}" ${attrs}>
    ${text}
  </button>`;
}

createScreen=function(){

  let html=oldCreate22();

  const hold=game==='holdem';

  const settings=`
    <details class="section22">
      <summary>🔒 Приватность</summary>

      <div class="form">
        <label>
          Пароль комнаты
          <input name="password" maxlength="32"
            type="password" autocomplete="new-password"
            placeholder="Без пароля">
        </label>

        <div class="muted">
          Игроки будут вводить пароль при подключении.
        </div>
      </div>
    </details>

    <details class="section22">
      <summary>⏱ Дополнительное время</summary>

      <div class="form">

        ${input('bank','Таймбанк, секунд',60,0,600)}

        <div class="muted">
          Общий запас времени на игровую сессию.
          До 15 дополнительных секунд за один ход.
        </div>

      </div>
    </details>

    ${(hold||game==='blackjack')&&!walletMode?`
      <details class="section22">
        <summary>🪙 Управление докупками</summary>

        <div class="form">

          ${input('rebuyAmount',
            'Размер докупки',1000,10,10000000)}

          ${input('maxRebuys',
            'Максимум докупок',0,0,100)}

          <div class="muted">
            0 — без ограничения количества.
          </div>

          ${checkbox('approval',
            'Подтверждение администратором',false)}

        </div>
      </details>
    `:''}

    <div class="grid2">
      ${button22('Сохранить шаблон','save-preset','small')}
      ${button22('Загрузить шаблон','load-preset','small')}
    </div>
  `;

  return html.replace(
    '<button class="btn primary big" type="submit">',
    settings+'<button class="btn primary big" type="submit">'
  );
};

function toolbar22(){

  const m=management22();

  if(!m) return '';

  const requests=m.requests?.length||0;

  return `
    <div class="tools22">
      ${state.settings.wallet?`<span class="badge22">На балансе${state.settings.pointValue?' · за очко '+state.settings.pointValue:''}</span>`:''}
      <button class="btn small" data-club="reactions" aria-label="Реакции">☺</button>
      <button class="btn small" data-club="chat">Чат</button>
      <button class="btn small" data-club="profile">Профиль</button>
      ${button22('Сессия','stats','small')}

      ${host22()?
        button22(
          'Управление'+(requests?' · '+requests:''),
          'admin',
          'small admin22'
        ):''}

      ${m.locked?'<span class="badge22">🔒</span>':''}

    </div>

    ${m.paused?`
      <div class="pause22">
        ${state.phase==='playing'?
          'Пауза после текущей раздачи':
          'Игра приостановлена'}
      </div>
    `:''}
  `;
}

function timebank22(){

  const m=management22();

  if(!m||state.phase!=='playing'||
     state.turnId!==me.id||
     !state.deadline||m.bank<=0)
    return '';

  const amount=Math.min(15,m.bank);

  return `<div class="bank22">
    <span>⏱ Запас: ${m.bank} с</span>

    ${button22(
      m.bankUsed?'Использовано':'+'+amount+' секунд',
      'timebank',
      'small',
      m.bankUsed?'disabled':''
    )}
  </div>`;
}

lobby=function(){
  return toolbar22()+oldLobby22();
};

table=function(){

  let html=oldTable22();

  html=html.replace(
    '<div class="glass dock stack">',
    '<div class="glass dock stack">'+timebank22()
  );

  return toolbar22()+html;
};

results=function(){

  let html=oldResults22();

  const m=management22();

  if(!m) return html;

  html=html.replace(
    /<button[^>]*data-action="rebuy"[^>]*>[\s\S]*?<\/button>/,
    ''
  );

  const mine=state.players.find(p=>p.id===me.id);

  if(state.settings.game!=='pineapple'&&
     state.settings.rebuy&&mine?.stack===0){

    html+=button22(
      m.requested?'Запрос отправлен':
        'Докупить '+m.options.rebuyAmount,
      'rebuy',
      'green',
      m.requested?'disabled':''
    );
  }

  return html;
};

function signed22(n){
  return (n>0?'+':'')+
    Number(n).toLocaleString('ru-RU');
}

function statsText22(){

  const m=management22();

  if(!m) return '';

  const lines=[
    '🍍 ANANAS',
    state.settings.title,
    'Раздач: '+state.handNo,
    ''
  ];

  for(const p of m.stats){

    const result=state.settings.game!=='pineapple'&&
      state.phase==='playing'&&!p.left?
      'стек '+p.stack+', в банке '+p.committed:
      signed22(p.result)+(state.settings.pointValue?' очк. · '+signed22(p.stack-p.initial)+' фиш.':'');

    lines.push(p.name+': '+result);
  }

  return lines.join('\n');
}

function statsPane22(){
  const m=management22();
  const hold=state.settings.game!=='pineapple';

  return `
    <h2>Статистика сессии</h2>

    <div class="muted">
      ${esc(state.settings.title)} · ${state.handNo} раздач
    </div>

    ${m.stats.map(p=>{

      const running=hold&&state.phase==='playing'&&!p.left;

      return `<div class="member22">

        <div class="row between">

          <strong>
            ${esc(p.name)} ${p.left?'· вышел':''}
          </strong>

          ${running?
            `<span class="muted">В игре</span>`:
            `<strong class="${p.result>=0?'positive':'negative'}">
              ${signed22(p.result)}${state.settings.pointValue?' очк. · '+signed22(p.stack-p.initial)+' фиш.':''}
            </strong>`}

        </div>

        ${hold?`
          <div class="metrics22">

            <div>
              <small>Старт</small>
              <b>${p.initial}</b>
            </div>

            <div>
              <small>Пополнения</small>
              <b>${p.extra}</b>
            </div>

            <div>
              <small>Стек</small>
              <b>${p.stack}</b>
            </div>

          </div>

          <div class="muted">
            Докупок: ${p.rebuys}
            · Выдач: ${p.grants}
            ${running?' · В банке: '+p.committed:''}
          </div>
        `:''}

      </div>`;
    }).join('')}

    ${button22('Скопировать результаты','copy','primary')}
  `;
}

function adminPane22(){

  const m=management22();
  const s=state.settings;
  const playing=state.phase==='playing';

  return `
    <h2>👑 Управление столом</h2>

    <div class="muted">
      Комната #${state.code} · ${s.max} мест
    </div>

    <div class="grid2">

      ${button22(
        m.paused?'▶ Продолжить':'⏸ Пауза',
        'pause'
      )}

      ${button22(
        m.locked?'🔓 Открыть':'🔒 Закрыть',
        'lock'
      )}

    </div>

    ${m.password?`
      <div class="hint22">
        🔒 Подключение защищено паролем
      </div>
    `:''}

    ${playing?`
      <div class="hint22">
        Управление фишками, исключение игроков и
        изменение правил доступны между раздачами.
        Для этого можно заранее включить паузу.
      </div>
    `:''}

    ${m.requests?.length?`
      <h3>Запросы на докупку</h3>

      ${m.requests.map(p=>`

        <div class="member22">

          <div class="row between">
            <b>${esc(p.name)}</b>
            <b>+${p.amount}</b>
          </div>

          <div class="grid2">

            ${button22(
              'Принять','approve','green small',
              `data-id="${esc(p.id)}"`
            )}

            ${button22(
              'Отклонить','decline','red small',
              `data-id="${esc(p.id)}"`
            )}

          </div>

        </div>

      `).join('')}
    `:''}

    <h3>Игроки</h3>

    ${state.players.map(p=>`

      <div class="member22">

        <div class="row">

          ${avatar(p)}

          <div class="grow">

            <b>${esc(p.name)}</b>

            <div class="muted">
              ${p.online?'В сети':'Не в сети'}
              ${s.game!=='pineapple'?
                ' · '+p.stack+' фишек':''}
            </div>

          </div>

          ${p.id===state.host?'👑':''}

        </div>

        <div class="member-actions22">

          ${s.game!=='pineapple'&&!s.wallet?
            button22(
              '＋ Фишки',
              'grant',
              'small',
              `data-id="${esc(p.id)}" ${playing?'disabled':''}`
            ):''}

          ${p.id!==me.id&&!isBot23(p.id)?
            button22(
              'Передать права',
              'transfer',
              'small',
              `data-id="${esc(p.id)}"`
            ):''}

          ${p.id!==me.id?
            button22(
              'Исключить',
              'kick',
              'small red',
              `data-id="${esc(p.id)}" ${playing?'disabled':''}`
            ):''}

        </div>

      </div>

    `).join('')}

    <details class="section22">

      <summary>⚙ Изменить правила</summary>

      <form id="admin-form22" class="form">

        ${s.game==='holdem'?`

          <div class="grid2">

            ${input('sb','Малый блайнд',s.sb,1,100000)}

            ${input('bb','Большой блайнд',s.bb,1,200000)}

          </div>

          ${input('ante','Анте',s.ante,0,100000)}

        `:''}

        ${input('timer','Время хода',s.timer,0,120)}

        ${input('delay','Пауза между раздачами',s.delay,2,30)}

        ${checkbox('auto','Автоматическая раздача',s.auto)}

        <button type="submit"
          class="btn primary" ${playing?'disabled':''}>
          Применить
        </button>

      </form>

    </details>

    ${button22(
      'Завершить сессию',
      'finish',
      'red',
      playing?'disabled':''
    )}
  `;
}

function passwordPane22(){

  return `
    <h2>Вход в комнату</h2>

    <div class="muted">Код: ${esc(joinCode22)}</div>

    <form id="join-form22" class="form">

      <label>
        Пароль, если установлен

        <input name="password"
          autocomplete="off"
          type="password"
          maxlength="32"
          placeholder="Необязательно">
      </label>

      <button type="submit" class="btn primary">
        Войти
      </button>

    </form>
  `;
}

// Keep the sheet mounted while a turn changes. Inputs retain their live values.
function updateSheet44(layer,content){
  const markup=`<div class="sheet-top22">
    <div class="handle22"></div>${button22('✕','close','small')}
  </div>${content}`;
  let sheet=layer.querySelector('.sheet22');
  if(!sheet||layer.dataset.pane!==pane22){
    layer.dataset.pane=pane22;
    layer.innerHTML='<div class="overlay22"><div class="sheet22" role="dialog" aria-modal="true">'+markup+'</div></div>';
    return;
  }
  const next=document.createElement('template');
  next.innerHTML=markup;
  const scroll=sheet.scrollTop;
  const oldRules=sheet.querySelector('#admin-form22')?.closest('details');
  const newRules=next.content.querySelector('#admin-form22')?.closest('details');
  if(oldRules&&newRules){
    oldRules.querySelector('[type=submit]').disabled=newRules.querySelector('[type=submit]').disabled;
    // A settings form can move when the hint above it appears or disappears.
    newRules.dataset.preserve='rules';
  }
  const elements=Array.from(next.content.children);
  elements.forEach((elem,i)=>{
    const current=sheet.children[i];
    if(elem.dataset.preserve==='rules'){
      if(oldRules!==current)sheet.insertBefore(oldRules,current||null);
      return;
    }
    if(!current){sheet.append(elem);return}
    if(current===oldRules){sheet.insertBefore(elem,current);return}
    if(current.isEqualNode(elem))return;
    if(current.matches('.member22')&&elem.matches('.member22')){
      const a=current.querySelector('.grow'),b=elem.querySelector('.grow');
      if(a&&b&&a.querySelector('b')?.textContent===b.querySelector('b')?.textContent){
        a.innerHTML=b.innerHTML;
        if(current.isEqualNode(elem))return;
      }
    }
    current.replaceWith(elem);
  });
  while(sheet.children.length>elements.length)sheet.lastElementChild.remove();
  sheet.scrollTop=scroll;
}

function paneRender22(){

  let layer=document.getElementById('layer22');

  if(!layer){
    layer=document.createElement('div');
    layer.id='layer22';
    document.body.appendChild(layer);
  }

  if(!pane22){
    layer.innerHTML='';
    return;
  }

  if(pane22!=='password'&&!state){
    pane22='';
    layer.innerHTML='';
    return;
  }

  if(pane22==='admin'&&!host22()){
    pane22='';
    layer.innerHTML='';
    return;
  }

  const content=pane22==='admin'?
    adminPane22():
    pane22==='stats'?
      statsPane22():
      passwordPane22();

  updateSheet44(layer,content);
}

render=function(){

  oldRender22();

  if(socket&&socket!==noticeSocket22){

    noticeSocket22=socket;

    socket.on('notice22',d=>toast(d.text));
  }

  if(!pane22) return;

  if(state&&pane22==='password') pane22='';

  paneRender22();
};

async function request22(event,data={}){

  const success=await send(event,data);

  if(success&&pane22) paneRender22();

  return success;
}

document.addEventListener('click',async e=>{

  const oldJoin=e.target.closest('[data-action="join"]');

  if(oldJoin&&!state){

    e.preventDefault();
    e.stopImmediatePropagation();

    const code=document.getElementById('code')?.value.trim()||'';

    if(!/^\d{4}$/.test(code)){
      toast('Введите код из четырёх цифр');
      return;
    }

    joinToken24=undefined;
    joinCode22=code;
    pane22='password';
    paneRender22();

    return;
  }

  if(e.target.classList.contains('overlay22')){
    pane22='';
    paneRender22();
    return;
  }

  const button=e.target.closest('[data-a22]');

  if(!button||button.disabled) return;

  e.preventDefault();

  const action=button.dataset.a22;
  const id=button.dataset.id;

  const m=management22();

  haptic();

  switch(action){

    case 'admin':
    case 'stats':
      pane22=action;
      paneRender22();
      break;

    case 'close':
      pane22='';
      paneRender22();
      break;

    case 'timebank':
      await request22('game:timebank',{
        version:state.version,
        code:state.code
      });
      break;

    case 'pause':
      await request22('admin:pause',{
        value:!m.paused
      });
      break;

    case 'lock':
      await request22('admin:lock',{
        value:!m.locked
      });
      break;

    case 'grant':{

      const value=prompt(
        'Сколько виртуальных фишек выдать?',
        String(state.settings.stack)
      );

      if(value===null) break;

      const amount=Number(value);

      if(!Number.isSafeInteger(amount)||amount<1){
        toast('Введите корректную сумму');
        break;
      }

      if(await request22('admin:grant',{id,amount}))
        toast('Фишки выданы');

      break;
    }

    case 'transfer':

      if(confirm('Передать права администратора?')){
        await request22('admin:transfer',{id});
      }

      break;

    case 'kick':

      if(confirm('Исключить игрока из комнаты?')){
        await request22('admin:kick',{id});
      }

      break;

    case 'finish':

      if(confirm('Завершить сессию для всех игроков?')){

        if(await request22('admin:finish')){
          pane22='';
          paneRender22();
        }
      }

      break;

    case 'rebuy':

      if(await request22('chips:request')){
        toast('Запрос на докупку обработан');
      }

      break;

    case 'approve':
    case 'decline':

      await request22('chips:answer',{
        id,
        approve:action==='approve'
      });

      break;

    case 'copy':

      try{
        await navigator.clipboard.writeText(statsText22());

        toast('Результаты скопированы');
      }catch{
        toast('Браузер не разрешил копирование');
      }

      break;

    case 'save-preset':{

      const f=document.getElementById('creator');

      if(!f||!f.reportValidity()) break;

      const values={};

      for(const el of f.elements){

        if(!el.name||el.name==='password') continue;

        values[el.name]=el.type==='checkbox'?
          el.checked:el.value;
      }

      save('preset22_'+game,JSON.stringify(values));

      toast('Шаблон сохранён');

      break;
    }

    case 'load-preset':{

      try{

        const saved=pref('preset22_'+game);

        if(!saved){
          toast('Сначала сохраните шаблон');
          break;
        }

        const values=JSON.parse(saved);

        const f=document.getElementById('creator');

        for(const el of f.elements){

          if(!el.name||el.name==='password'||
             !(el.name in values)) continue;

          if(el.type==='checkbox'){
            el.checked=!!values[el.name];
          }else{
            el.value=values[el.name];
          }
        }

        toast('Шаблон загружен');

      }catch{
        toast('Ошибка загрузки шаблона');
      }

      break;
    }
  }
},true);

document.addEventListener('submit',async e=>{

  if(e.target.id==='join-form22'){

    e.preventDefault();

    const form=new FormData(e.target);

    const success=await send('join',{
      code:joinCode22,invitation:joinToken24,
      password:String(form.get('password')||'')
    });

    if(success){
      pane22='';
      paneRender22();
    }
  }

  if(e.target.id==='admin-form22'){

    e.preventDefault();

    const form=new FormData(e.target);

    const data=Object.fromEntries(form.entries());

    data.auto=form.has('auto');

    if(await request22('admin:settings',data)){
      toast('Правила обновлены');
    }
  }
});

// END ANANAS CLIENT 22





// ANANAS_CLIENT_23

const LEVEL_NAMES23={

  easy:'🟢 Новичок',

  normal:'🔵 Любитель',

  hard:'🟠 Опытный',

  expert:'🔴 Эксперт'
};

let difficulty23=pref('difficulty23','normal');

if(!Object.hasOwn(LEVEL_NAMES23,difficulty23))
  difficulty23='normal';

const previousToolbar23=toolbar22;
const previousPane23=paneRender22;
const previousHome23=home;
const previousSeat23=seat21;
const previousTable23=holdemTable;
const previousControls23=holdemControls;
const previousPreferences23=preferences;

function isBot23(id){

  return state?.bots23?.find(
    p=>p.id===id
  );
}

function botButton23(text,action,extra='',attrs=''){

  return `<button type="button"
    class="btn ${extra}"
    data-b23="${action}"
    ${attrs}>
    ${text}
  </button>`;
}

home=function(){

  const original=previousHome23()
    .replace('v2.2','v2.4.12')
    .replace('ROOM MANAGEMENT','CLUB EDITION');

  return original.replace(
    '<div class="glass join21">',
    `<button type="button" class="btn walletPlay" data-action="wallet-screen">${game==="blackjack"?"♦":game==="holdem"?"♠":"🍍"}　Игра на балансе</button>
    <button type="button"
      class="btn ai-quick23"
      data-b23="quick">

      <span class="ai-icon23">🤖</span>

      <span class="grow">
        <b>Игра с ботами</b>
        <small>Создать тренировочный стол</small>
      </span>

      <span>›</span>

    </button>

    <div class="glass join21">`
  );
};

toolbar22=function(){

  const previous=previousToolbar23();

  if(!host22()||state?.settings.wallet)
    return previous;

  return previous.replace(
    '<div class="tools22">',
    `<div class="tools22">

      ${botButton23(
        'Боты',
        'open',
        'small bots-button23'
      )}
    `
  );
};

seat21=function(p,pos){

  let html=previousSeat23(p,pos);

  const bot=isBot23(p.id);

  if(!bot) return html;

  html=html.replace(
    'class="player21',
    'class="player21 bot-seat23'
  );

  html=html.replace(
    /<div class="avatar">[\s\S]*?<\/div>/,
    `<div class="avatar bot-avatar23"
      title="${esc(LEVEL_NAMES23[bot.level])}">
      🤖
    </div>`
  );

  return html;
};

function levelButtons23(){

  return `<div class="levels23">

    ${Object.entries(LEVEL_NAMES23).map(([id,name])=>`

      <button type="button"
        class="level23 ${id===difficulty23?'selected23':''}"
        data-b23="difficulty"
        data-level="${id}">
        ${name}
      </button>

    `).join('')}

  </div>`;
}

function botPanel23(){

  const bots=state.bots23||[];

  const max=state.settings.max;

  const free=state.settings.game==='pineapple'&&state.phase!=='lobby'?0:max-state.players.length;

  const playing=state.phase==='playing';

  return `
    <h2>🤖 Управление ботами</h2>

    <div class="bot-summary23">

      <div>
        <small>Ботов</small>
        <b>${bots.length}</b>
      </div>

      <div>
        <small>Игроков</small>
        <b>${state.players.length-bots.length}</b>
      </div>

      <div>
        <small>Свободно</small>
        <b>${free}</b>
      </div>

    </div>

    ${playing?`
      <div class="hint22">
        Изменять состав игроков можно только
        между раздачами. Для удобства включите
        паузу в панели администратора.
      </div>
    `:''}

    <h3>Сложность нового бота</h3>

    ${levelButtons23()}

    ${botButton23(
      '＋ Добавить бота',
      'add',
      'primary',
      playing||free<=0?'disabled':''
    )}

    ${botButton23(
      'Заполнить свободные места',
      'fill',
      '',
      playing||free<=0?'disabled':''
    )}

    <h3>Боты за столом</h3>

    ${bots.length?bots.map(p=>`

      <div class="member22">

        <div class="row">

          <div class="avatar bot-avatar23">
            🤖
          </div>

          <div class="grow">

            <b>${esc(p.name)}</b>

            <div class="muted">
              ${state.settings.game==='pineapple'?signed22(p.score)+' очк.':p.stack.toLocaleString('ru-RU')+' фишек'}
            </div>

          </div>

          ${botButton23(
            'Удалить',
            'remove',
            'small red',
            `data-id="${esc(p.id)}"
            ${playing?'disabled':''}`
          )}

        </div>

        <select
          data-bot-level23="${esc(p.id)}"
          ${playing?'disabled':''}>

          ${Object.entries(LEVEL_NAMES23)
            .map(([id,name])=>`

              <option value="${id}"
                ${p.level===id?'selected':''}>
                ${name}
              </option>

            `).join('')}

        </select>

      </div>

    `).join(''):`

      <div class="empty-bots23">
        <div>🤖</div>
        Пока нет добавленных ботов
      </div>

    `}

    ${bots.length?
      botButton23(
        'Удалить всех ботов',
        'clear',
        'red',
        playing?'disabled':''
      ):''}

    ${botButton23('Готово','close','primary')}
  `;
}

function quickPanel23(){
  const pine=game==='pineapple';

  return `
    <h2>🤖 Игра с ботами</h2>

    <div class="muted">
      ${game==='blackjack'?'Блэкджек':pine?'Ананас':'Холдем'} · Тренировка без изменения баланса и рейтинга.
    </div>

    <h3>Сложность</h3>

    ${levelButtons23()}

    <form class="form" id="quick-form23">

      ${input('count23','Количество ботов',pine?1:3,game==='blackjack'?0:1,game==='blackjack'?5:pine?2:9)}

      ${game==='blackjack'?bj47.options(true):pine?checkbox('royalties23','Учитывать роялти'): `
      ${input('stack23','Стартовый стек',1000,10,10000000)}

      <div class="grid2">

        ${input('sb23','Малый блайнд',5,1,100000)}

        ${input('bb23','Большой блайнд',10,1,200000)}

      </div>`}

      ${input('timer23','Время хода',30,0,120)}

      <button type="submit"
        class="btn primary big">
        Начать игру
      </button>

    </form>
  `;
}

paneRender22=function(){

  if(pane22!=='bots23'&&pane22!=='quick23'){
    previousPane23();
    return;
  }

  if(
    pane22==='bots23'&&
    (!state||!host22())
  ){
    pane22='';
    previousPane23();
    return;
  }

  let layer=document.getElementById('layer22');

  if(!layer){

    layer=document.createElement('div');

    layer.id='layer22';

    document.body.appendChild(layer);
  }

  updateSheet44(layer,pane22==='bots23'?botPanel23():quickPanel23());
};

document.addEventListener('click',async e=>{

  const button=e.target.closest('[data-b23]');

  if(!button||button.disabled) return;

  const action=button.dataset.b23;

  const id=button.dataset.id;

  haptic();

  switch(action){

    case 'open':

      pane22='bots23';

      paneRender22();

      break;

    case 'quick':

      pane22='quick23';

      paneRender22();

      break;

    case 'close':

      pane22='';

      paneRender22();

      break;

    case 'difficulty':

      difficulty23=button.dataset.level;

      save('difficulty23',difficulty23);

      document.querySelectorAll('.level23')
        .forEach(el=>{

          el.classList.toggle(
            'selected23',
            el.dataset.level===difficulty23
          );
        });

      break;

    case 'add':

      button.disabled=true;

      await request22('bot23:add',{
        level:difficulty23
      });

      break;

    case 'fill':

      button.disabled=true;

      await request22('bot23:fill',{
        level:difficulty23
      });

      break;

    case 'remove':

      await request22('bot23:remove',{id});

      break;

    case 'clear':

      if(confirm('Удалить всех ботов?')){

        await request22('bot23:clear');
      }

      break;
  }
});

document.addEventListener('change',async e=>{

  const el=e.target;

  if(el.hasAttribute('data-bot-level23')){

    await request22('bot23:level',{

      id:el.dataset.botLevel23,

      level:el.value
    });
  }

  if(el.name==='confirmAllin23'){

    save('confirmAllin23',el.checked?'1':'0');
  }
});

document.addEventListener('submit',async e=>{

  if(e.target.id!=='quick-form23') return;

  e.preventDefault();

  const form=new FormData(e.target);

  const submit=e.target.querySelector('[type="submit"]');

  if(submit.disabled) return;

  submit.disabled=true;

  const count=Number(form.get('count23'));

  const stack=Number(form.get('stack23'));

  const sb=Number(form.get('sb23'));

  const bb=Number(form.get('bb23'));

  const timer=Number(form.get('timer23'));

  if(game==='blackjack'&&form.get('variant')==='duel'&&!count){toast('Для дуэли добавьте соперника');submit.disabled=false;return}
  if(sb>bb||stack<bb){

    toast('Проверьте стек и блайнды');

    submit.disabled=false;

    return;
  }

  pane22='';

  paneRender22();

  const created=await send('create',{

    game,
    variant:form.get('variant'),minBet:form.get('minBet'),
    royalties:form.has('royalties23'),
    title:'Тренировка с ботами',

    max:count+1,

    stack,

    sb,

    bb,

    ante:0,

    timer,

    delay:5,

    auto:true,

    rebuy:true,

    rebuyAmount:stack,

    maxRebuys:0,

    approval:false,

    bank:60
  });

  if(!created) return;

  if(game==='blackjack'&&!count){await send('start');return}
  const filled=await send('bot23:fill',{

    level:difficulty23
  });

  if(!filled) return;

  await send('start');
});

preferences=function(){

  const html=previousPreferences23();

  return html.replace(

    '<h3>Эффекты</h3>',

    `<h3>Управление</h3>

    ${checkbox(
      'confirmAllin23',
      'Подтверждение олл-ина',
      pref('confirmAllin23','1')==='1'
    )}

    <h3>Эффекты</h3>`
  );
};

document.addEventListener('click',e=>{

  const el=e.target.closest('[data-action]');

  if(
    !el||
    !state||
    state.settings.game!=='holdem'||
    state.phase!=='playing'||
    pref('confirmAllin23','1')!=='1'
  ) return;

  const p=state.players.find(x=>x.id===me.id);

  if(!p||state.turnId!==me.id) return;

  let allin=false;

  if(el.dataset.action==='raise'){

    const amount=Number(
      document.getElementById('raiseAmount')?.value
    );

    allin=amount===p.stack+p.bet;
  }

  if(el.dataset.action==='call'){

    allin=state.call>=p.stack&&p.stack>0;
  }

  if(allin&&!confirm(
    'Поставить все оставшиеся '+p.stack+' фишек?'
  )){

    e.preventDefault();
    e.stopImmediatePropagation();
  }

},true);

function evaluate23(list){

  const map=new Map();

  for(const c of list){

    map.set(c.r,(map.get(c.r)||0)+1);
  }

  const groups=[...map.entries()]
    .sort((a,b)=>b[1]-a[1]||b[0]-a[0]);

  const values=groups.map(x=>x[0]);

  const shape=groups.map(x=>x[1]).join('');

  const flush=list.every(c=>c.s===list[0].s);

  let straight=0;

  if(groups.length===5){

    if(values[0]-values[4]===4)
      straight=values[0];

    if(values.join(',')==='14,5,4,3,2')
      straight=5;
  }

  if(list.length===3)return [shape==='3'?3:shape==='21'?1:0,...values];
  if(straight&&flush) return [8,straight];

  if(shape==='41') return [7,...values];

  if(shape==='32') return [6,...values];

  if(flush) return [5,...values];

  if(straight) return [4,straight];

  if(shape==='311') return [3,...values];

  if(shape==='221') return [2,...values];

  if(shape==='2111') return [1,...values];

  return [0,...values];
}

function compare23(a,b){

  for(let i=0;i<Math.max(a.length,b.length);i++){

    const diff=(a[i]||0)-(b[i]||0);

    if(diff) return diff;
  }

  return 0;
}

function best23(list){

  if(list.length<5) return null;

  let result=null;

  function pick(start,chosen){

    if(chosen.length===5){

      const value=evaluate23(chosen);

      if(!result||compare23(value,result.value)>0){

        result={value,cards:[...chosen]};
      }

      return;
    }

    for(let i=start;i<list.length;i++){

      pick(i+1,[...chosen,list[i]]);
    }
  }

  pick(0,[]);

  return result;
}

function label23(value){

  const names=[

    'Старшая карта',

    'Пара',

    'Две пары',

    'Сет',

    'Стрит',

    'Флеш',

    'Фулл-хаус',

    'Каре',

    'Стрит-флеш'
  ];

  if(value[0]===8&&value[1]===14)
    return 'Роял-флеш';

  return names[value[0]];
}

function ownHand23(){

  if(!state||state.settings.game!=='holdem')
    return null;

  const mine=state.players.find(
    p=>p.id===me.id
  );

  if(!mine||mine.fold||mine.cards?.length!==2)
    return null;

  return best23([
    ...mine.cards,
    ...(state.board||[])
  ]);
}

holdemControls=function(){

  const old=previousControls23();

  const result=ownHand23();

  const hero=state.players.find(p=>p.id===me.id);
  if(!hero||hero.fold||hero.cards?.length!==2) return old;
  return `
    <div class="odds45">
      <strong>${result?label23(result.value):'Префлоп'}</strong>
      <span id="chance45">Считаем…</span>
    </div>
    ${old}
  `;
};

function highlight23(){

  if(
    !state||
    state.phase!=='result'||
    state.settings.game!=='holdem'||
    !state.result?.reveal
  ) return;

  const mine=state.players.find(
    p=>p.id===me.id
  );

  if(!mine||mine.fold) return;

  const result=ownHand23();

  if(!result) return;

  let top=null;

  for(const p of state.players){

    if(p.fold||p.cards?.length!==2) continue;

    const hand=best23([
      ...p.cards,
      ...state.board
    ]);

    if(!top||compare23(hand.value,top)>0)
      top=hand.value;
  }

  if(!top||compare23(result.value,top)!==0)
    return;

  const used=new Set(
    result.cards.map(c=>c.r+':'+c.s)
  );

  const boardNodes=document.querySelectorAll(
    '.community21 .card:not(.blank)'
  );

  boardNodes.forEach((el,i)=>{

    const c=state.board[i];

    if(c&&used.has(c.r+':'+c.s))
      el.classList.add('winning23');
  });

  const handNodes=document.querySelectorAll(
    '.me21 .hole21 .card'
  );

  handNodes.forEach((el,i)=>{

    const c=mine.cards[i];

    if(c&&used.has(c.r+':'+c.s))
      el.classList.add('winning23');
  });
}

const observer23=new MutationObserver(()=>{

  highlight23();
});

observer23.observe(app,{
  childList:true
});

// END ANANAS CLIENT 23





