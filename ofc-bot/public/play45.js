'use strict';
const play45=(()=>{
  let hand='',drag,task,job='',answer='',release;
  const motion=()=>!document.body.classList.contains('no-motion21') &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches && !!Element.prototype.animate;
  const center=r=>({x:r.left+r.width/2,y:r.top+r.height/2});
  function snapshot(){
    const items=new Map();
    if(!hand||!motion())return items;
    for(const el of app.querySelectorAll('.table-layout .card:not(.blank),.bet21')){
      const seat=el.closest('[data-seat]');
      const hole=el.closest('.hole21');
      const bj=el.closest('.bj-felt');
      const key=bj?'bj:'+(seat?.dataset.seat||'dealer')+':'+Array.from((seat||el.closest('.bj-dealer')).querySelectorAll('.card')).indexOf(el):hole?'seat:'+seat.dataset.seat+':'+Array.from(hole.children).indexOf(el):
        el.dataset.bet?'bet:'+el.dataset.bet:'face:'+el.dataset.face;
      const r=el.getBoundingClientRect();
      items.set(key,{el,r,zone:el.closest("[data-line]")?.dataset.line,...center(r),face:el.dataset.face,amount:el.dataset.bet&&el.textContent.trim()});
    }
    return items;
  }
  function clone(item){
    const ghost=item.el.cloneNode(true);
    ghost.className=item.el.className+' flight45';
    ghost.removeAttribute('data-action');
    ghost.removeAttribute('data-undo');
    Object.assign(ghost.style,{left:item.r.left+'px',top:item.r.top+'px',
      width:item.r.width+'px',height:item.r.height+'px',fontSize:item.font||'16px'});
    document.body.append(ghost);
    return ghost;
  }
  function animate(before){
    const next=snapshot();
    const area=app.querySelector('.arena21,.ofc-table,.bj-felt');
    if(!area||!motion())return;
    const origin=center(area.getBoundingClientRect());
    let n=0;
    for(const [key,item] of next){
      const prev=before.get(key);
      const bet=key.startsWith('bet:');
      const el=item.el;
      if(prev&&prev.face===item.face&&prev.amount===item.amount&&prev.zone===item.zone&&
         !release)continue;
      let start=release?.face===item.face?release:prev;
      if(bet){
        const seat=[...app.querySelectorAll('.player21')].find(x=>x.dataset.seat===el.dataset.bet);
        if(seat)start=center(seat.getBoundingClientRect());
      }
      const dx=(start?.x??origin.x)-item.x,dy=(start?.y??origin.y)-item.y;
      const flip=prev&&prev.face!==item.face;
      if(prev&&!flip&&!bet&&Math.hypot(dx,dy)<3)continue;
      const delay=start?0:Math.min(520,n++*64);
      el.animate([
        {translate:dx+'px '+dy+'px',rotate:start?'0deg':'-19deg',scale:start?'1':'.48',opacity:start?1:0,transform:flip?'rotateY(90deg)':'none'},
        {translate:'0px -3px',rotate:'1deg',scale:'1.03',opacity:1,offset:.81,transform:'none'},
        {translate:'0px 0px',rotate:'0deg',scale:'1',opacity:1,transform:'none'}
      ],{duration:start?290:460,delay,easing:'cubic-bezier(.2,.7,.25,1)',fill:'backwards'});
    }
    for(const [key,item] of before){
      if(next.has(key))continue;
      const ghost=clone(item);
      const target=key.startsWith('face:')&&app.querySelector('.round44');
      const dest=target?center(target.getBoundingClientRect()):origin;
      const anim=ghost.animate([{opacity:1,transform:'none'},
        {opacity:0,transform:'translate('+(dest.x-item.x)+'px,'+(dest.y-item.y)+'px) rotate(24deg) scale(.25)'}],
        {duration:360,easing:'ease-in',fill:'forwards'});
      anim.onfinish=anim.oncancel=()=>ghost.remove();
    }
  }
  function update(before){
    const bank=app.querySelector('.dock .bank22');
    if(bank)app.querySelector('.turn45,.place44')?.append(bank);
    const id=app.classList.contains('playing44')?state.code+':'+state.handNo:'';
    if(drag&&drag.sig!==activeVersion)end();
    const same=id===hand;
    hand=id;
    if(hand)animate(same?before:new Map());
    release=null;
    odds();
  }
  function odds(){
    const out=document.getElementById('chance45');
    if(!out){clearTimeout(task);job=answer='';return}
    out.onclick=()=>toast('Оценка против случайных рук. Ауты могут усилить вашу комбинацию, но не гарантируют победу.');
    const hole=state.players.find(p=>p.id===me.id).cards;
    const data={hole,board:state.board||[],opponents:state.players.filter(p=>!p.fold&&p.id!==me.id).length};
    const key=JSON.stringify(data);
    if(key===job){out.textContent=answer||'Считаем…';return}
    clearTimeout(task);
    job=key;answer='';
    const fail=()=>{if(job===key)out.textContent=answer='Оценка недоступна'};
    const iter=oddsEngine45.batches(data);
    function run(){
      if(job!==key)return;
      try{
        const until=performance.now()+4;
        let step;
        do{step=iter.next()}while(!step.done&&performance.now()<until);
        if(!step.done){task=setTimeout(run,6);return}
        const r=step.value;
        answer='Победа ≈'+r.win+'% · Ничья '+r.tie+'%'+(r.outs==null?'':' · Ауты '+r.outs);
        const live=document.getElementById('chance45');
        if(live)live.textContent=answer;
      }catch{fail()}
    }
    task=setTimeout(run,16);
  }
  function end(){
    if(!drag)return;
    drag.ghost?.remove();
    drag.el.style.opacity='';
    drag.target?.classList.remove('target45');
    drag=null;
  }
  let suppress=false;
  document.addEventListener('click',e=>{
    if(suppress&&e.detail){e.preventDefault();e.stopImmediatePropagation();suppress=false}
  },true);
  document.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0)return;
    suppress=false;
    const el=e.target.closest('.pine44 .card[data-index],.pine44 .card[data-undo]');
    if(!el||state?.turnId!==me.id)return;
    end();
    drag={el,id:e.pointerId,x:e.clientX,y:e.clientY,sig:activeVersion,
      i:Number(el.dataset.index??el.dataset.undo),r:el.getBoundingClientRect(),font:getComputedStyle(el).fontSize};
    el.setPointerCapture?.(e.pointerId);
  });
  document.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const x=e.clientX-drag.x,y=e.clientY-drag.y;
    if(!drag.ghost&&Math.hypot(x,y)<7)return;
    if(!drag.ghost){drag.ghost=clone(drag);drag.el.style.opacity='.22'}
    drag.ghost.style.transform='translate('+x+'px,'+y+'px) rotate(-5deg) scale(1.09)';
    drag.target?.classList.remove('target45');
    drag.target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-line],.dock');
    drag.target?.classList.add('target45');
  });
  document.addEventListener('pointerup',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const {ghost,i,el,sig}=drag;
    end();
    if(!ghost)return;
    suppress=true;
    if(sig!==activeVersion||state.turnId!==me.id)return;
    const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-line],.dock');
    const line=target?.dataset.line;
    const rest=placed.filter(p=>p.i!==i);
    const hero=state.players.find(p=>p.id===me.id);
    if(line){
      if(rest.length>=need46(hero))toast('Уже выбрано достаточно карт');
      else if(hero.board[line].length+rest.filter(p=>p.line===line).length>=caps[line])toast('Ряд заполнен');
      else {placed=[...rest,{i,line}];haptic()}
    }else if(target)placed=rest;
    selected=null;
    release={face:el.dataset.face,x:e.clientX,y:e.clientY};
    render();
  });
  document.addEventListener('pointercancel',end);
  window.addEventListener('blur',end);
  return {snapshot,update};
})();

