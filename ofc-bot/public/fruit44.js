'use strict';
(()=>{
  const joint=`<svg viewBox="0 0 64 64" aria-hidden="true">
    <g transform="rotate(-32 32 32)" stroke="#624633" stroke-width="1.25">
      <path d="M5 22L60 28L60 36L5 42Z" fill="#fff3d4"/>
      <path d="M45 27L60 28V36L45 37Z" fill="#d59755"/>
      <path d="M9 34L43 28M21 40L38 32" stroke="#d7c4a4"/>
      <ellipse cx="6" cy="32" rx="4" ry="10" fill="#634843"/>
      <path d="M4 26L8 30L5 34L8 36L5 39" stroke="#ff8d3c" stroke-width="3" fill="none"/>
    </g></svg>`;
  const bud=`<svg viewBox="0 0 64 64" aria-hidden="true">
    <path d="M31 58L34 44" stroke="#b09b53" stroke-width="5"/>
    <path d="M31 55Q5 50 9 37Q3 30 16 24Q10 14 25 15L33 4L43 17Q58 16 51 30Q64 41 45 50Z" fill="#49752b" stroke="#263b25" stroke-width="2"/>
    <g fill="#89b445" stroke="#315928" stroke-width="2">
      <path d="M32 44Q14 32 12 39Q14 49 32 44M29 36Q32 17 20 22Q14 30 29 36M34 33Q33 20 46 21Q48 30 34 33M34 42Q40 30 51 34Q47 43 34 42M32 26Q22 15 33 11Q43 17 32 26"/>
    </g>
    <path d="M20 33Q35 33 30 48M34 38Q46 40 43 32M39 21Q32 24 33 30" stroke="#e9a23c" stroke-width="2.5" fill="none"/>
    <g fill="#dae990"><circle cx="19" cy="26" r="2"/><circle cx="35" cy="30" r="2"/><circle cx="21" cy="42" r="2"/><circle cx="43" cy="37" r="2"/></g>
  </svg>`;
  let last=0;
  document.addEventListener('click',e=>{
    const fruit=e.target.closest('#fruit44');
    if(!fruit||state||screen!=='home'||Date.now()-last<400)return;
    last=Date.now();
    const rect=fruit.getBoundingClientRect();
    const x=rect.left+rect.width/2,y=rect.top+rect.height/2;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches||document.body.classList.contains('no-motion21');
    const layer=document.createElement('div');
    layer.ariaHidden='true';
    layer.style.cssText='position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:490';
    document.body.append(layer);
    for(let i=0;i<(reduced?4:24);i++){
      const piece=document.createElement('span');
      piece.innerHTML=i%2?bud:joint;
      const size=23+Math.random()*21;
      piece.style.cssText='position:absolute;left:'+(x-size/2)+'px;top:'+(y-size/2)+'px;width:'+size+'px;filter:drop-shadow(1px 3px 4px #0005)';
      layer.append(piece);
      const dx=(Math.random()*.95+.025)*innerWidth-x;
      const frames=Array.from({length:25},(_,j)=>{
        const t=j/24;
        const h=(innerHeight+170)*t*t-70*t;
        return {transform:'translate('+(t*dx)+'px,'+h+'px) rotate('+((i%3-1)*570*t+120*t)+'deg)',opacity:Math.min(1,10*(1-t))};
      });
      if(reduced){
        piece.style.transform='translate('+i*34+'px,44px)';
      }else piece.animate(frames,{duration:1250+Math.random()*850,delay:i*21,fill:'both'});
    }
    setTimeout(()=>layer.remove(),reduced?850:2700);
  });
})();
