'use strict';
const club24=(()=>{
  const panel=document.createElement('dialog');
  panel.className='club24';
  document.body.append(panel);
  const el=sel=>panel.querySelector(sel);
  const gameName=g=>g==='blackjack'?'Блэкджек':g==='holdem'?'Холдем':'Ананас';
  const date=t=>new Date(t).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'});
  const faces=list=>list.map(c=>(ranks[c.r]||c.r)+suits[c.s]).join(' ');
  const action=(key,title)=>`<button type="button" class="btn small" data-club="${key}">${title}</button>`;
  let mode='',link='',caption='',page=0;

  let stopPresence=()=>{};
  function close(){
    stopPresence();
    mode='';
    panel.close();
    panel.replaceChildren();
  }
  panel.oncancel=close;
  function hand(h){
    const hold=h.game==='holdem',bj=h.game==='blackjack';
    return `<details><summary>${gameName(h.game)}${h.wallet?' · Баланс':''} · №${h.num} · ${signed22(h.delta)}${h.pointValue?' очк. · '+signed22(h.results[h.seat].chips)+' фиш.':''}
      <small>${esc(h.title)} · #${h.code} · ${date(h.at)}</small></summary>
      ${bj?'<p>'+(h.variant==='duel'?'Общий банк':'Дилер · '+faces(h.dealer))+'</p>':hold?`<p>Ваши карты · ${faces(h.cards)}<br>Стол · ${faces(h.board)||'—'}</p>`:''}
      ${h.pointValue?'<small>Фишек за очко · '+h.pointValue+'</small>':''}
      ${h.results.map((p,i)=>`<p>${esc(p.name)}${i===h.seat?' (вы)':''} · ${signed22(p.delta)}${h.pointValue?' очк. · '+signed22(p.chips)+' фиш.':''}
        <small>${bj?p.hands.map(x=>faces(x.cards)+' · ставка '+x.bet).join(' / '):hold?'Вложено '+p.paid+(p.fold?' · фолд':''):
          [p.board.top,p.board.middle,p.board.bottom].map(faces).join(' / ')}</small></p>`).join('')}
      ${h.winners.map(w=>`<small>${esc(w.name)} · ${esc(w.label)} · ${w.amount}</small>`).join('')}
      <h4>Ходы</h4>
      ${h.moves.map(m=>`<small>${bj?(m.street?'Игра':'Ставки'):hold?['Префлоп','Флоп','Тёрн','Ривер'][m.street]:'Раунд '+(m.street+1)}
        · ${esc(m.name)} · ${esc(m.action)}${m.bet?' ('+m.bet+')':''}</small>`).join('')}
    </details>`;
  }

  const number=n=>n.toLocaleString('ru-RU');
  function funds(w){
    return `<small>Доступно для игры</small><b>${number(w.available)} фишек</b>
      <small>За столом · ${number(w.reserved)}　Всего · ${number(w.balance)}</small>`;
  }
  function credited(d){
    if(el('#funds')) el('#funds').innerHTML=funds(d.wallet);
    toast((d.amount<0?'Списано ':'Зачислено ')+number(Math.abs(d.amount))+' фишек');
  }
  function metrics(stats){
    const count=stats.reduce((n,s)=>n+s.hands,0);
    const wins=stats.reduce((n,s)=>n+s.wins,0);
    const rate=count?Math.round(wins/count*1000)/10:0;
    return `<div class="summary42">
      <div><b>${number(count)}</b><small>Раздачи</small></div>
      <div><b>${number(wins)}</b><small>Победы</small></div>
      <div><b>${count?number(rate)+'%':'—'}</b><small>Винрейт</small></div>
    </div>
    <small>Победа — раздача с положительным итогом. Винрейт учитывает все завершённые раздачи.</small>
    <div class="switch42">${['holdem','pineapple','blackjack'].map(g=>`<button data-stats="${g}">${gameName(g)}</button>`).join('')}</div>
    <div id="metrics42"></div>`;
  }
  function showGame(stats,g){
    panel.querySelectorAll('[data-stats]').forEach(b=>{
      b.setAttribute('aria-pressed',String(g===b.dataset.stats));
      b.onclick=()=>showGame(stats,b.dataset.stats);
    });
    const target=el('#metrics42');
    const s=stats.find(x=>x.game===g);
    if(!s){target.innerHTML='<article>В этом режиме ещё нет завершённых раздач.</article>';return}
    const bj=g==='blackjack',hold=g!=='pineapple';
    const rows=[['Столов',s.rooms],['Раздач',s.hands],['Винрейт',number(s.winRate)+'%'],
      ['Победы',s.wins],['Поражения',s.losses],['В ноль',s.draws],
      ['Лучшая серия',s.streak],bj?['Блэкджеки',s.combos[0].count]:[hold?'Фолды':'Фолы',hold?s.folds:s.fouls],['Рекорд',signed22(s.best)]];
    const total=s.combos.reduce((n,c)=>n+c.count,0);
    target.innerHTML=`<article>
      <div class="result42"><strong>${signed22(s.total)} ${hold?'фишек':'очков'}</strong>
      <small>В среднем ${signed22(Math.round(100*s.total/s.hands)/100)}</small></div>
      <div class="grid42">${rows.map(([k,v])=>`<div><small>${k}</small><b>${v}</b></div>`).join('')}</div>
    </article><h3>Комбинации · ${number(total)}</h3>
    <small>${bj?'После сплита каждая рука учитывается отдельно.':hold?'Лучшая пятёрка от флопа до конца раздачи, если вы не сбросили карты.':'По одной комбинации на каждую линию. Раздачи с фолом исключены.'}</small>
    <table class="counts42"><thead><tr><th>Комбинация</th>${hold?'<th>Доля</th>':'<th>Верх</th><th>Центр</th><th>Низ</th>'}<th>Всего</th></tr></thead>
    <tbody>${s.combos.slice().reverse().map(c=>{
      const pct=total?100*c.count/total:0;
      return `<tr><td>${c.name}<div style="width:${pct}%"></div></td>
        ${hold?`<td>${number(Math.round(pct*10)/10)}%</td>`:c.lines.map(n=>`<td>${n}</td>`).join('')}<td>${c.count}</td></tr>`;
    }).join('')}</tbody></table>`;
  }
  function admin(){
    if(!me?.admin)return;
    el('section').innerHTML=`<div id="credits42">
      <input id="find42" type="search" placeholder="Поиск по имени или ID" maxlength="40" aria-label="Поиск игрока">
      <div class="switch42 directory49">
        <button id="all49" aria-pressed="true">Все</button>
        <button id="online49" aria-pressed="false">Онлайн</button>
      </div>
      <small>Онлайн — приложение подключено к серверу.</small>
      <div id="people42"></div>
      <div class="row between directory49" id="pager49"><button class="btn small" id="prev49">‹ Назад</button><small id="range49"></small><button class="btn small" id="next49">Далее ›</button></div>
    </div>`;
    const search=el('#find42'),list=el('#people42');
    const all=el('#all49'),live=el('#online49'),prev=el('#prev49'),next=el('#next49'),range=el('#range49'),pager=el('#pager49');
    let request=0,offset=0,onlineOnly=false,detail=false,wait;
    function find(){
      if(!list.isConnected)return;
      clearTimeout(wait);wait=null;
      detail=false;
      prev.disabled=next.disabled=true;
      const seq=++request;
      socket.timeout(8000).emit('wallet:search',{q:search.value,online:onlineOnly,offset},(err,d)=>{
        if(seq!==request||!list.isConnected)return;
        if(err||!d?.ok){list.textContent='Не удалось загрузить игроков';return}
        all.textContent='Все · '+number(d.total);
        live.textContent='Онлайн · '+number(d.online);
        if(!d.players.length&&offset){offset=Math.max(0,offset-20);find();return}
        pager.hidden=!offset&&!d.more;
        range.textContent=(offset+1)+'–'+(offset+d.players.length);
        prev.disabled=!offset;next.disabled=!d.more;
        list.innerHTML=d.players.map((p,i)=>`<button type="button" class="user42" data-index="${i}"><span>${esc(p.name)}<small class="status49 ${p.online?'live49':''}">● ${p.online?'Онлайн':'Офлайн'}</small><small>ID ${esc(p.id)} · Рейтинг ${number(p.rating)}</small><small>В клубе с ${date(p.joined)}</small></span><b>${number(p.balance)}　›</b></button>`).join('')||'Игрок не найден';
        list.querySelectorAll('button').forEach(button=>button.onclick=()=>{
          detail=true;clearTimeout(wait);request++;pager.hidden=true;
          const p=d.players[button.dataset.index];
          list.innerHTML=`<p>${esc(p.name)} · ID ${esc(p.id)}</p>
            <small>Доступно · ${number(p.available)}　За столом · ${number(p.reserved)}</small>
            <form class="adjust43"><input type="number" min="1" max="10000000" step="1" required placeholder="Количество фишек" aria-label="Количество фишек">
              <button type="submit" class="btn small primary" value="credit">Начислить</button>
              <button type="submit" class="btn small red" value="debit" ${p.available?'':'disabled'}>Списать</button>
            </form>
            <div class="rating44"><b>Рейтинг · ${number(p.rating)}</b><small>Сброс сохранит фишки, историю и статистику.</small>
            <button type="button" class="btn small red" id="resetRating44" ${p.rating?'':'disabled'}>Обнулить рейтинг</button></div>
            <button type="button" class="btn small">Назад</button>`;
          list.lastElementChild.onclick=find;
          el('#resetRating44').onclick=e=>{
            if(!confirm('Обнулить рейтинг игрока '+p.name+' (ID '+p.id+') с '+p.rating+' до 0?'))return;
            e.currentTarget.disabled=true;
            socket.timeout(10000).emit('rating:reset',{id:p.id,expected:p.rating},(error,result)=>{
              if(!list.isConnected)return;
              toast(error||!result?.ok?'Не удалось подтвердить сброс':result.changed?'Рейтинг обнулён':'Данные изменились, проверьте рейтинг');
              find();
            });
          };
          const form=list.querySelector('form');
          let busy=false;
          form.onsubmit=e=>{
            e.preventDefault();
            if(busy||!e.submitter)return;
            const debit=e.submitter.value==='debit';
            const amount=Number(form.querySelector('input').value);
            if(debit&&amount>p.available)return toast('Свободно только '+number(p.available)+' фишек');
            const left=p.available+(debit?-amount:amount);
            if(!confirm((debit?'Списать ':'Начислить ')+number(amount)+' фишек?\n'+p.name+' · ID '+p.id+'\nБудет доступно: '+number(left)))return;
            busy=true;
            form.querySelectorAll('button').forEach(b=>b.disabled=true);
            socket.timeout(15000).emit(debit?'wallet:debit':'wallet:credit',
              {id:p.id,amount,ref:crypto.randomUUID(),expected:p.available},(error,result)=>{
              if(!list.isConnected)return;
              if(error||!result?.ok) toast(result?.error||'Проверьте баланс перед повтором');
              else toast((result.added?(debit?'Списано. ':'Начислено. '):'Без изменений. ')+'Баланс · '+number(result.balance));
              find();
            });
          };
        });
      });
    }
    function filter(value){
      onlineOnly=value;offset=0;
      all.setAttribute('aria-pressed',String(!value));
      live.setAttribute('aria-pressed',String(value));
      find();
    }
    all.onclick=()=>filter(false);
    live.onclick=()=>filter(true);
    prev.onclick=()=>{offset=Math.max(0,offset-20);find()};
    next.onclick=()=>{offset+=20;find()};
    search.oninput=()=>{offset=0;request++;clearTimeout(wait);wait=setTimeout(find,180)};
    function changed(){
      if(detail||!list.isConnected||wait)return;
      wait=setTimeout(()=>{wait=null;if(!detail)find()},350);
    }
    const channel=socket;
    channel.on('presence:changed',changed);
    stopPresence=()=>{clearTimeout(wait);channel.off('presence:changed',changed);stopPresence=()=>{}};
    find();
  }
  function ledgerPanel(){
    const box=el('#ledger48'),log=el('#records48'),more=el('#more48');
    let offset=0,loading=false;
    const fetchNext=async()=>{
      if(loading)return;
      loading=true;more.disabled=true;
      try{
        const data=await reels48.rpc('wallet:ledger',{offset});
        const names={admin:'Администратор',slots:'Автомат',blackjack:'Блэкджек',pineapple:'Ананас',holdem:'Холдем'};
        const html=data.items.map(row=>`<article>
          <div class="row between"><b>${names[row.game]||'Игра'}</b><b class="${row.delta>=0?'positive':'negative'}">${signed22(row.delta)}</b></div>
          <small>${date(row.at)} ${row.code?' · #'+esc(row.code):''} ${esc(row.title||'')}</small>
          <small>${row.bet!=null?'Ставка '+row.bet+' · ':''}${row.payout!=null?'Выплата '+row.payout:row.game==='admin'?(row.delta<0?'Списание':'Начисление'):row.delta>0?'Выигрыш':row.delta<0?'Проигрыш':'Возврат'}</small>
        </article>`).join('');
        log.insertAdjacentHTML('beforeend',html||(!offset?'Операций пока нет.':''));
        offset+=data.items.length;more.hidden=!data.more;
      }catch(e){toast(e.message)}
      finally{loading=false;more.disabled=false}
    };
    box.ontoggle=()=>{if(box.open&&!offset)fetchNext()};
    more.onclick=fetchNext;
    const slotBox=el('#slotProfile48');
    slotBox.ontoggle=async()=>{
      if(!slotBox.open)return;
      try{
        const data=await reels48.rpc('slots:info');
        slotBox.querySelector('div').innerHTML=data.modes.map((s,i)=>`<h3>${i?'Баланс':'Тренировка'} · ${s.spins} вращ.</h3>
        <small>Итог ${signed22(s.net)} · Побед ${s.counts.reduce((a,b)=>a+b,0)}</small>
        ${reels48.counters(s)}`).join('')+'<small>Обе темы используют общие счётчики.</small>';
      }catch(e){toast(e.message)}
    };
  }


  function profile(before){
    const request=++page;
    socket.timeout(6000).emit('profile',{before},(err,d)=>{
      if(mode!=='profile'||page!==request) return;
      if(err||!d?.ok){
        el('section').textContent='Не удалось загрузить профиль. Попробуйте ещё раз.';
        return;
      }
      if(!before) el('section').innerHTML=`
        <div class="identity24">${avatar(d.user)}<div><b>${esc(d.user.name)}</b>
        <small>В клубе с ${new Date(d.user.joined).toLocaleDateString('ru-RU')}</small></div></div>
        <small>Мой ID · ${esc(d.user.id)}</small>
        <article id="funds">${funds(d.wallet)}</article>
        <details id="ledger48"><summary>История баланса</summary><div id="records48"></div><button class="btn small" id="more48">Ещё операции</button></details>
        <details id="slotProfile48"><summary>Автомат · Счётчики побед</summary><div>Загрузка…</div></details>
        <div class="rating44"><b>Рейтинг · ${number(d.user.rating)}</b>
          <small>За раздачи между людьми с версии 2.4.4. Победа +10, проигрыш −5, минимум 0.</small>
        </div>
        ${metrics(d.stats)}
        <details><summary>Достижения · ${d.badges.filter(b=>b[2]).length}/${d.badges.length}</summary>
        ${d.badges.map(([title,hint,yes])=>`<div class="badge24 ${yes?'earned':''}">${yes?'◆':'◇'} ${title}<small>${hint}</small></div>`).join('')}
        </details><h3>История раздач</h3><div id="history24"></div>`;
      if(!before){
        ledgerPanel();
        showGame(d.stats,d.stats.some(s=>s.game===game)?game:d.stats[0]?.game||game);

      }
      el('#history24').insertAdjacentHTML('beforeend',d.items.map(hand).join('')||'Здесь появятся завершённые раздачи.');
      el('[data-club="more"]')?.remove();
      if(d.more){
        el('section').insertAdjacentHTML('beforeend',action('more','Показать ещё'));
        el('[data-club="more"]').onclick=e=>{
          e.currentTarget.disabled=true;
          profile(d.items.at(-1).seq);
        };
      }
    });
  }

  function messages(){
    const log=el('[role="log"]');
    log.innerHTML=state.chat.map(m=>`<article class="${m.id===me.id?'own24':''}">
      <small>${esc(m.name)} · ${date(m.at)}</small>${esc(m.text)}</article>`).join('')||
      '<small>Начните разговор за столом</small>';
    log.dataset.count=String(state.chat.length);
    log.scrollTop=log.scrollHeight;
  }
  function receive({code,message}){
    if(state?.code!==code) return;
    state.chat=[...state.chat,message].slice(-100);
    if(mode==='chat') messages();
    else if(message.id!==me.id) toast(message.name+' · '+message.text.slice(0,65));
  }
  function invitation(){
    const payload=state.code+'_'+state.invitation;
    const bot=config.bot.replace(/^@/,'');
    link=config.local?location.origin+'/?room='+payload:
      bot?'https://t.me/'+bot+(config.shortName?'/'+config.shortName:'')+'?startapp='+payload:'';
    caption='🍍 ANANAS · '+state.settings.title+' · '+gameName(state.settings.game)+(state.settings.wallet?' · вход '+state.settings.stack+' фишек':'')+(state.settings.pointValue?' · за очко '+state.settings.pointValue:'')+
      ' · #'+state.code+' · '+state.players.length+'/'+state.settings.max;
    el('section').innerHTML=`<article>${esc(caption)}
      <small>${state.management.locked?'Вход закрыт. ':''}${state.management.password?'Пароль передайте отдельно.':''}</small></article>
      ${link?`<input readonly aria-label="Ссылка на стол" value="${esc(link)}">
        ${config.local?'':action('telegram','Отправить в Telegram')}
        ${action('copy','Скопировать ссылку')}`:'Укажите BOT_USERNAME на сервере.'}
      ${host22()?action('renew','Заменить ссылку'):''}
      <small>После замены прежняя ссылка перестанет работать. Вход по коду останется доступен.</small>`;
  }
  function refresh(){
    if(mode==='invite') invitation();
    if(mode==='chat'&&el('[role=log]')?.dataset.count!==String(state.chat.length)) messages();
    if(mode&&mode!=='owner'&&mode!=='reactions'&&state?.turnId===me.id) el('strong').textContent='Ваш ход · '+state.code;
    else if(mode) el('strong').textContent=title(mode);
  }
  const title=k=>({owner:'Админка · Игроки',reactions:'Реакции',invite:'Приглашение',chat:'Чат стола',profile:'Профиль'})[k];
  function open(k){
    stopPresence();
    if(screen==="slots")reels48.pause();
    mode=k;
    panel.innerHTML=`<div class="head24"><strong>${title(k)}</strong>${action('close','Закрыть')}</div><section>Загрузка…</section><output></output>`;
    panel.showModal();
    if(k==='profile') profile();
    if(k==='owner') admin();
    if(k==='reactions'){
      el('section').innerHTML='<div class="reactions44">'+emojis.map(e=>
        '<button type="button" data-reaction="'+e+'">'+e+'</button>').join('')+'</div>';
      el('.reactions44').onclick=e=>{
        const reaction=e.target.closest('[data-reaction]')?.dataset.reaction;
        if(reaction){close();send('emoji',{e:reaction})}
      };
    }
    if(k==='chat'){
      el('section').innerHTML=`<div role="log"></div><form><input required maxlength="400" placeholder="Сообщение" aria-label="Сообщение">
        <button class="btn small primary">Отправить</button></form><small>За столом видны последние 100 сообщений</small>`;
      el('form').onsubmit=async e=>{
        e.preventDefault();
        const field=el('input'),text=field.value;
        if(await send('chat',{text})&&field.value===text) field.value='';
      };
    }
    refresh();
  }
  document.addEventListener('click',async e=>{
    const key=e.target.closest('[data-club]')?.dataset.club;
    if(!key) return;
    if(title(key)) open(key);
    if(key==='close') close();
    if(key==='telegram') tg.openTelegramLink('https://t.me/share/url?url='+encodeURIComponent(link)+'&text='+encodeURIComponent(caption));
    if(key==='renew'&&confirm('Заменить ссылку для всех игроков?')) await send('invite:renew');
    if(key==='copy'){
      try{await navigator.clipboard.writeText(link);e.target.textContent='Скопировано'}
      catch{el('input')?.select();e.target.textContent='Выделено для копирования'}
    }
  });
  return {open,close,receive,refresh,credited};
})();
boot();

