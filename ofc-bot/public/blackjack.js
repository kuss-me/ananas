'use strict';
const bj47=(()=>{
  const dealerIcon=`<svg viewBox="0 0 48 48" width="38" height="38" aria-hidden="true">
    <g fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
      <path d="M24 7v6M6 22v8m36-8v8"/><rect x="10" y="13" width="28" height="23" rx="8"/>
      <path d="M18 22v3m12-3v3m-10 5h8M17 39l14 5v-5l-14 5z"/></g><circle cx="24" cy="6" r="3" fill="currentColor"/></svg>`;
  function options(quick=false){
    return `<label>Соперник
      <select name="variant"><option value="dealer">Дилер-бот</option><option value="duel">Друг против друга</option></select>
    </label>
    <div class="grid2">
      ${input(quick?'stack23':'stack',!quick&&walletMode?'Вход с баланса':'Стек',1000,10,10000000)}
      ${input('minBet','Ставка',10,1,10000000)}
    </div>
    <small class="muted">С дилером это минимум. Между игроками ставка одинаковая, победитель забирает банк.</small>
    ${!quick&&!walletMode?checkbox('rebuy','Разрешить докупки'):''}`;
  }
  function rules(){
    return `<div class="home glass pad stack"><h2>Блэкджек</h2>
      <p>Наберите до 21 очка. Туз даёт 1 или 11, картинки — 10. Туз и десятка или картинка с раздачи дают блэкджек. Он сильнее обычного 21.</p>
      <h3>Против дилера</h3>
      <p>Если у дилера сразу блэкджек, карты открываются без добора. При своих 21 добирать нельзя. Дилер-бот не занимает место. Он добирает до 17 и останавливается на любых 17. Шесть колод перемешиваются перед каждой раздачей. Победа оплачивается 1 к 1, блэкджек — 3 к 2 с округлением вниз. При равенстве ставка возвращается. Перебор всегда проигрывает.</p>
      <p>Удвоение даёт одну карту. Пару одного ранга можно разделить один раз за вторую ставку. Разделённым тузам дают по карте. После сплита 21 оплачивается как обычная победа.</p>
      <h3>Друг против друга</h3>
      <p>У всех одна ставка, ограниченная наименьшим стеком. Руки закрыты до вскрытия. Лучшая рука забирает банк. При равенстве победители делят его поровну, остаток идёт по порядку мест. Если у всех перебор, ставки возвращаются. Удвоения и сплита нет.</p>
      <p>По таймеру до ставки — пропуск, после ставки — стоп. На балансе используются виртуальные фишки. Рейтинг меняется только при игре людей друг против друга.</p>
      ${btn('Понятно','home','primary')}</div>`;
  }
  function dealer(s){
    return s.variant==='dealer'?'Дилер-бот':'Друг против друга';
  }
  function hand(h,active){
    return `<div class="bj-hand ${active?'focus47':''}"><div class="cards">
      ${h.hidden?'<span class="card back"></span>'.repeat(2):cards(h.cards)}</div>
      ${h.value?`<b class="${h.value>21?'negative':''}">${h.value===21&&!h.split&&h.cards.length===2?'BJ':h.value}</b>`:''}</div>`;
  }
  function seat(p,mine=false){
    const turn=p.id===state.turnId;
    return `<section class="bj-seat ${turn?'active47':''} ${mine?'hero47':''}" data-seat="${esc(p.id)}">
      <div class="bj-info"><strong>${mine?'Вы':(isBot23(p.id)?'🤖 ':'')+esc(p.name)}</strong>
      <span>${prettyNumber21(p.stack)}</span>${p.total?`<em>● ${p.total}</em>`:''}</div>
      <div class="bj-hands">${p.hands?.map((h,i)=>hand(h,turn&&p.index===i&&p.hands.length>1)).join('')||''}</div>
      ${!mine||p.skip?`<small>${p.skip?'Пропуск':turn?'Ходит':esc(p.last)}</small>`:''}</section>`;
  }
  function table(){
    const duel=state.settings.variant==='duel';
    const others=state.players.filter(p=>p.id!==me.id);
    const mine=state.players.find(p=>p.id===me.id);
    const dealerCards=state.dealer||[];
    const sum=dealerCards.reduce((s,c)=>s+(c.r===14?1:Math.min(c.r,10)),0);
    const total=sum<=11&&dealerCards.some(c=>c.r===14)?sum+10:sum;
    return `<div class="bj-felt ${duel?'duel47':''} ${others.length>3?'many47':''}">
      <div class="bj-dealer">${duel?`<div class="bj-pot">Общий банк · ${state.pot}</div>`:`
        <div class="dealer-name">${dealerIcon}<strong>Дилер-бот${total?' · '+total:''}</strong></div>
        <div class="cards">${cards(dealerCards)}${dealerCards.length===1?'<span class="card back"></span>':''}</div>`}
      </div>
      <div class="bj-seats">${others.map(p=>seat(p)).join('')||'<span class="bj-print">BLACKJACK<br>3 ∶ 2</span>'}</div>
      ${seat(mine,true)}</div>`;
  }
  function reason(mine){
    if(state.result.cancelled)return '';
    const h=mine.hands?.[0];
    const natural=h&&!h.split&&h.cards.length===2&&h.value===21;
    let text='';
    if(!h)text=mine.last||'Вы не участвовали в раздаче';
    else if(state.result.dealerNatural)text=natural?'Два блэкджека с раздачи · ставка возвращена':'У дилера блэкджек с двух карт. Добора нет.';
    else if(natural)text='У вас блэкджек с двух карт. Добор не нужен.';
    else if(mine.hands.some(x=>x.timedOut))text='Время хода истекло. Сервер выбрал «Стоп».';
    return text?'<div class="bj-reason">'+esc(text)+'</div>':'';
  }
  function controls(){
    const mine=state.players.find(p=>p.id===me.id);
    const current=state.players.find(p=>p.id===state.turnId);
    const duel=state.settings.variant==='duel';
    const min=duel?state.roundBet:Math.min(state.settings.minBet,mine.stack);
    const turn=mine.id===state.turnId;
    const caption=turn?(!state.street?'Ваша ставка':mine.hands.length>1?'Рука '+(mine.index+1):'Ваш ход'):'Ходит '+esc(current?.name);
    return `<div class="turn45"><b>${caption}</b><span data-timer class="timer"></span></div>
      ${!turn?`<div class="center muted">${dealer(state.settings)} · №${state.handNo} · ${state.street?'Розыгрыш':'Ставки'}</div>`:
      state.street?`<div class="actions">
        ${btn('Взять карту','bj-hit','green')}${btn('Стоп','bj-stand','red')}</div>
        ${!duel?`<div class="actions">${btn('Удвоить','bj-double','',state.canDouble?'':'disabled')}${btn('Сплит','bj-split','',state.canSplit?'':'disabled')}</div>`:''}`:`
        ${duel?'':`<div class="bj-stake"><input id="bjRange" aria-label="Ставка с шагом 5" type="range" min="${min}" max="${min+5*Math.ceil((mine.stack-min)/5)}" value="${min}" step="5" aria-valuetext="${min}">
          <input id="bjNumber" aria-label="Сумма" type="number" min="${min}" max="${mine.stack}" value="${min}" inputmode="numeric"></div>`}
        <div class="actions">${btn('Пропустить','bj-skip')}${btn('Ставка '+min,'bj-bet','primary')}</div>`}`;
  }
  document.addEventListener('input',e=>{
    if(!['bjRange','bjNumber'].includes(e.target.id))return;
    const range=document.getElementById('bjRange');
    const amount=document.getElementById('bjNumber');
    if(e.target===range)amount.value=Math.min(Number(range.value),Number(amount.max));
    else range.value=amount.value===amount.max?range.max:amount.value;
    range.setAttribute('aria-valuetext',amount.value);
    document.querySelector('[data-action="bj-bet"]').textContent='Ставка '+amount.value;
  });
  let lastBet=null;
  document.addEventListener('click',e=>{
    const action=e.target.closest('[data-action]')?.dataset.action;
    if(!action?.startsWith('bj-')||state?.settings.game!=='blackjack')return;
    const type=action.slice(3);
    const input=document.getElementById('bjNumber');
    if(type==='bet'&&input&&(!input.value||!input.reportValidity()))return;
    // The next action row can appear directly underneath a second tap on Bet.
    if(type==='bet'){
      lastBet={at:performance.now(),x:e.clientX,y:e.clientY,hand:state.handNo,code:state.code};
    }else if(lastBet&&lastBet.hand===state.handNo&&lastBet.code===state.code&&
      e.detail&&performance.now()-lastBet.at<500&&Math.hypot(lastBet.x-e.clientX,lastBet.y-e.clientY)<40){
      lastBet=null;
      toast('Ставка принята. Выберите действие.');
      return;
    }
    move({type,amount:type==='bet'?Number(input?.value??state.roundBet):undefined});
  });
  return {table,controls,rules,options,dealer,reason};
})();

