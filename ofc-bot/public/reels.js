'use strict';
const reels48=(()=>{
 const $=s=>document.querySelector(s);
 const themes=[['Косяк','Шишка','Бонг','Лист','Зажигалка','Золотая шишка'],['Вишня','Лимон','Персик','Виноград','Колокол','Семёрка']];
 const prizes=[0,6,10,16,30,75,100];
 const bets=[1,5,10,25,50,100,250,500,1000];
 let classic=pref('slot-theme','classic')!=='green',cash=false,idx=2,auto=false,spinning=false,info=null,timer,gen=0;
 let faces=[0,5,2],message='Выберите ставку',until=0;
 function symbol(i){
   if(classic&&i!==5)return ['🍒','🍋','🍑','🍇','🔔'][i];
   if(classic)return '<i class="seven48">7</i>';
   const bud=i===5?'#ffcd32':'#98d244',dark=i===5?'#a95f09':'#26704b';
   const leaf='<path d="M50 86Q24 91 10 69L35 72Q12 58 7 32Q28 40 42 60Q32 37 50 6Q68 37 58 60Q72 40 93 32Q88 58 65 72L90 69Q76 91 50 86" fill="#61bd4e"/><path d="M50 95V28M50 80L20 48M50 80L80 48" stroke="#22663f"/>';
   const cluster=`<g fill="${bud}" stroke="${dark}">${[[50,24],[36,39],[62,42],[30,57],[71,60],[47,54],[41,75],[60,74]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="14"/><path d="M${x-7} ${y}q2 -8 9 -7" stroke="#fff9a6"/>`).join('')}</g><path stroke="#e97d31" fill="none" d="M37 67q-5 -14 10 -16M59 64q10 -4 6 -16M48 43q12 -10 3 -18"/>`;
   const icon=[
    '<path d="M72 22Q61 10 79 5M85 28Q96 17 89 9" fill="none" stroke="#9ba0b6"/><path d="M10 78L68 22L83 38L22 91Z" fill="#fff6d8"/><path d="M10 78L24 64L37 78L22 91Z" fill="#e69f49"/><path d="M68 22L83 38L87 29L76 18Z" fill="#ff6341"/>',
    cluster,
    '<path d="M31 12H56V57Q84 74 61 91H25Q4 74 31 57Z" fill="#75dfcf"/><path d="M21 71H64L59 86H26Z" fill="#3792d6" stroke="none"/><path d="M51 74L77 43" stroke-width="10"/><path d="M64 34L91 48L78 58L66 52Z" fill="#fa9873"/><path d="M26 11H61" stroke-width="9"/><path d="M38 23V55" stroke="white"/>',
    leaf,
    '<rect x="28" y="39" width="45" height="53" rx="8" fill="#ff675c"/><path d="M29 40V26H50V40M29 52H71" fill="#91abbb"/><path d="M57 34Q45 21 63 4Q64 16 73 22Q77 34 57 34Z" fill="#ffbd36"/><path d="M38 61V79" stroke="white"/>',
    cluster+'<path d="M76 4L80 16L93 20L80 24L76 36L72 24L60 20L72 16Z" fill="#fff49c" stroke="#dc9822"/>'
   ][i];
   return `<svg viewBox="0 0 100 100" aria-label="${themes[0][i]}" stroke="#263b35" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round">${icon}</svg>`;
 }
 function rpc(event,data={}){
   return new Promise((ok,fail)=>socket.timeout(9000).emit(event,data,(e,d)=>e||!d?.ok?fail(Error(d?.error||'Проверьте соединение и историю')):ok(d)));
 }
 function counters(stats,theme=classic){
   const names=themes[Number(theme)];
   const legacy=stats.counts[0]||0;
   const rows=names.map((name,i)=>`<div><span class="triple49"><i aria-hidden="true">${symbol(i).repeat(3)}</i>${i===5?'Джекпот':name}</span><b>×${prizes[i+1]}</b><strong>${stats.counts[i+1]}</strong></div>`).join('');
   return '<div class="labels49"><span>Комбинация</span><span>Выплата</span><span>Побед</span></div><div class="pays48">'+rows+'</div>'+(legacy?'<small>До обновления · побед за пары — '+legacy+'. Они сохранены в общем итоге.</small>':'');
 }
 function screenHTML(){
   return `<section class="slot48 ${classic?'classic48':''}">
    <div class="rail48"><button class="btn small" data-slot="back">‹ Назад</button><button class="btn small" data-club="profile">Профиль</button><button class="btn small" data-slot="theme" aria-label="Сменить тему">${classic?'🌿 Зелёная':'🍒 Классика'}</button></div>
    <div class="modes48"><button data-slot="demo" aria-pressed="${!cash}">Тренировка</button><button data-slot="cash" aria-pressed="${cash}">С баланса</button></div>
    <div class="machine48">
      <div class="marquee48"><small>★　 A N A N A S 　★</small><h1>${classic?'Lucky Sevens':'Golden Buds'}</h1></div>
      <div class="glass48"><div class="wheels48">${faces.map(i=>`<div class="window48"><div class="strip48"><span>${symbol(i)}</span></div></div>`).join('')}</div>
      <button class="arm48" data-slot="spin" aria-label="Потянуть рычаг"><i></i></button></div>
      <output id="message48" aria-live="polite">${message}</output>
      <div class="values48"><div><small>${cash?'Баланс':'Демо-фишки'}</small><b id="money48">…</b></div>
        <div><small>Ставка</small><div><button data-slot="minus">−</button><b id="bet48">${bets[idx]}</b><button data-slot="plus">+</button></div></div></div>
      <div class="buttons48"><button data-slot="spin">Крутить</button><button data-slot="auto">Авто</button></div>
    </div>
    <div id="counts48"></div>
    <details><summary>Шансы и правила</summary><p>Одна линия. Выигрывают только три одинаковых символа. Пары не оплачиваются. Три семёрки или три золотые шишки дают джекпот ×100. Множитель включает ставку. Вероятность выигрыша 10%, расчётный возврат 95% на большой дистанции. Темы меняют только рисунки. Серия может закончиться в минусе.</p><p>Тренировка начинается с 1 000 фишек и пополняется при нуле. На балансе используются только виртуальные фишки профиля. Авто делает паузу на 10 секунд после победы. Стоп отменяет следующие вращения.</p></details>
    </section>`;
 }
 function amount(){return cash?info.available:info.demo||1000}
 function paint(){
   const root=$('.slot48');if(!root)return;
   root.querySelectorAll('[data-slot]').forEach(b=>{
     const k=b.dataset.slot;
     b.disabled=k==='auto'&&auto?false:spinning||auto||(!info&&!['back','theme'].includes(k));
     if(k==='auto')b.textContent=auto?'Стоп':'Авто';
   });
   $('#message48').textContent=message;
   $('#bet48').textContent=bets[idx];
   if(!info)return;
   const stats=info.modes[Number(cash)];
   $('#money48').textContent=amount().toLocaleString('ru-RU');
   $('#counts48').innerHTML=`<div class="payline48">Вращений · ${stats.spins}　 Итог · ${signed22(stats.net)}</div>`+counters(stats);
 }
 function stop(){
   clearInterval(timer);auto=false;until=0;
 }
 function reset(){
   stop();gen++;spinning=false;info=null;message='Выберите ставку';
 }
 async function mount(){
   reset();const token=gen;paint();
   try{const data=await rpc('slots:info');if(token===gen)info=data}
   catch(e){if(token===gen)message=e.message}
   if(token===gen)paint();
 }
 const reduced=()=>document.body.classList.contains('no-motion21')||matchMedia('(prefers-reduced-motion: reduce)').matches;
 function confetti(){
   const layer=document.createElement('div');layer.className='fest48';document.body.append(layer);
   for(let i=0;i<60;i++){
     const bit=document.createElement('i');layer.append(bit);
     bit.style.background=['#ffc247','#69ebc9','#ff6d99','#e7deff'][i%4];
     bit.style.left=Math.random()*100+'%';bit.style.top=Math.random()*40+'%';
     if(!reduced())bit.animate([{transform:'translateY(-42vh) rotate(0deg)'},{transform:'translate('+Math.round(Math.random()*200-100)+'px,108vh) rotate(680deg)'}],{duration:1200+Math.random()*1100,fill:'both'});
   }
   setTimeout(()=>layer.remove(),reduced()?400:2400);
 }
 async function roll(next){
   await Promise.all([...document.querySelectorAll('.strip48')].map(async(el,i)=>{
     if(!reduced()){
       const n=10+i*4;
       el.innerHTML=[faces[i],...Array.from({length:n-1},()=>Math.floor(Math.random()*6)),next[i]].map(k=>'<span>'+symbol(k)+'</span>').join('');
       const a=el.animate([{transform:'translateY(0)'},{transform:'translateY(-'+(100*n+5)+'%)',offset:.94},{transform:'translateY(-'+100*n+'%)'}],{duration:880+i*320,easing:'cubic-bezier(.27,.01,.23,1)'});
       await a.finished.catch(()=>{});
     }
     el.innerHTML='<span>'+symbol(next[i])+'</span>';
   }));
 }
 function schedule(win){
   if(!auto)return;
   until=Date.now()+(win?10000:750);
   const result=message;
   timer=setInterval(()=>{
     const seconds=Math.ceil((until-Date.now())/1000);
     if(seconds<=0){clearInterval(timer);spin();return}
     if(win&&$('#message48'))$('#message48').textContent=result+' · '+seconds+' с';
   },160);
 }
 async function spin(){
   if(spinning||!info||!online||!$('.slot48'))return;
   if(amount()<bets[idx]){stop();message='Уменьшите ставку или пополните баланс';paint();return}
   const token=gen;spinning=true;message='Барабаны крутятся…';paint();
   $('.machine48').classList.add('rolling48');
   try{
     const {spin:d,stats}=await rpc('slots:spin',{wallet:cash,classic,bet:bets[idx],ref:crypto.randomUUID()});
     if(token!==gen)return;
     await roll(d.reels);
     if(token!==gen)return;
     faces=d.reels;
     info.modes[Number(cash)]=stats;
     if(cash)info.available=d.after;else info.demo=d.after;
     message=d.delta>0?(d.index===6?'Джекпот! ':'')+'×'+d.multiplier+' · Выплата '+d.payout+' · +'+d.delta:'Ставка −'+d.bet;
     if(d.delta>0){confetti();haptic()}
     if(!cash&&!d.after){stop();message='Демо пополнено · 1 000'}
     schedule(d.delta>0);
   }catch(e){if(token===gen){stop();message=e.message}}
   finally{if(token===gen){spinning=false;$('.machine48')?.classList.remove('rolling48');paint()}}
 }
 document.addEventListener('click',e=>{
   const k=e.target.closest('[data-slot]')?.dataset.slot;
   if(!k)return;
   if(k==='auto'&&auto){stop();paint();return}
   if(spinning||auto)return;
   if(k==='back'){reset();screen='home';render();return}
   if(k==='theme'){classic=!classic;save('slot-theme',classic?'classic':'green');render();return}
   if(k==='demo'||k==='cash'){
     if(k==='cash'&&!cash&&!confirm('Использовать виртуальные фишки профиля? Каждая ставка меняет баланс.'))return;
     cash=k==='cash';render();return;
   }
   if(k==='minus'||k==='plus'){idx=Math.max(0,Math.min(bets.length-1,idx+(k==='plus'?1:-1)));paint();return}
   if(k==='auto'&&cash&&!confirm('Включить автопрокрут по '+bets[idx]+' фишек с баланса за вращение до нажатия «Стоп» или нехватки фишек?'))return;
   if(k==='auto')auto=true;
   spin();
 });
 function pause(){stop();paint()}
 document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
 window.addEventListener('pagehide',pause);
 return {screenHTML,mount,reset,pause,counters,rpc};
})();



