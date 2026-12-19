'use strict';
const club24=(()=>{
  const panel=document.createElement('dialog');
  panel.className='club24';
  document.body.append(panel);
  const el=sel=>panel.querySelector(sel);
  const gameName=g=>g==='holdem'?'Холдем':'Ананас';
  const date=t=>new Date(t).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'});
  const faces=list=>list.map(c=>(ranks[c.r]||c.r)+suits[c.s]).join(' ');
  const action=(key,title)=>`<button type="button" class="btn small" data-club="${key}">${title}</button>`;
  let mode='',link='',caption='',page=0;

  function close(){
    mode='';
    panel.close();
    panel.replaceChildren();
  }
  panel.oncancel=close;
  function hand(h){
    const hold=h.game==='holdem';
    return `<details><summary>${gameName(h.game)} · №${h.num} · ${signed22(h.delta)}
      <small>${esc(h.title)} · #${h.code} · ${date(h.at)}</small></summary>
      ${hold?`<p>Ваши карты · ${faces(h.cards)}<br>Стол · ${faces(h.board)||'—'}</p>`:''}
      ${h.results.map((p,i)=>`<p>${esc(p.name)}${i===h.seat?' (вы)':''} · ${signed22(p.delta)}
        <small>${hold?'Вложено '+p.paid+(p.fold?' · фолд':''):
          [p.board.top,p.board.middle,p.board.bottom].map(faces).join(' / ')}</small></p>`).join('')}
      ${h.winners.map(w=>`<small>${esc(w.name)} · ${esc(w.label)} · ${w.amount}</small>`).join('')}
      <h4>Ходы</h4>
      ${h.moves.map(m=>`<small>${hold?['Префлоп','Флоп','Тёрн','Ривер'][m.street]:'Раунд '+(m.street+1)}
        · ${esc(m.name)} · ${esc(m.action)}${m.bet?' ('+m.bet+')':''}</small>`).join('')}
    </details>`;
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
        ${d.stats.map(s=>`<article><b>${gameName(s.game)} · ${signed22(s.total)} ${s.game==='holdem'?'фишек':'очков'}</b>
          <small>Раздач · ${s.hands}　В плюсе · ${s.wins}　Лучший итог · ${signed22(s.best)}</small></article>`).join('')}
        <h3>Достижения · ${d.badges.filter(b=>b[2]).length}/${d.badges.length}</h3>
        ${d.badges.map(([title,hint,yes])=>`<div class="badge24 ${yes?'earned':''}">${yes?'◆':'◇'} ${title}<small>${hint}</small></div>`).join('')}
        <h3>История раздач</h3><div id="history24"></div>`;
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
    caption='🍍 ANANAS · '+state.settings.title+' · '+gameName(state.settings.game)+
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
    if(mode==='chat') messages();
    if(mode&&state?.turnId===me.id) el('strong').textContent='Ваш ход · '+state.code;
    else if(mode) el('strong').textContent=title(mode);
  }
  const title=k=>({invite:'Приглашение',chat:'Чат стола',profile:'Профиль'})[k];
  function open(k){
    mode=k;
    panel.innerHTML=`<div class="head24"><strong>${title(k)}</strong>${action('close','Закрыть')}</div><section>Загрузка…</section><output></output>`;
    panel.showModal();
    if(k==='profile') profile();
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
  return {open,close,receive,refresh};
})();
boot();
