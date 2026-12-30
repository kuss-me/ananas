'use strict';
const {createHmac,timingSafeEqual}=require('node:crypto');

const welcome=[
  '🍍 Добро пожаловать в ANANAS!',
  'Ты зашёл на одну раздачу. Мы тоже так говорили. В четверг.',
  '♠️ Холдем — блефуй с друзьями, пока калькулятор шансов пытается тебя отговорить.',
  '🍍 Ананас — разложи 13 карт, попади в фантазию и попробуй объяснить, что фол был частью плана.',
  '🃏 Блэкджек — играй против друзей или дилера. У него нет совести, зато на 17 он останавливается.',
  '🎰 Слоты — собери три одинаковых символа. Три семёрки или три золотые шишки дают ×100.',
  'Создай комнату, позови друзей по ссылке или потренируйся с ботами. В профиле — статистика, достижения и история фишек.',
  'Фишки виртуальные. Удовольствие от победы над другом — настоящее.'
].join('\n\n');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function install(app,{token,ownerId,base,enabled=true,fetcher=global.fetch,sleep=wait,now=Date.now}){
  if(!enabled||!token)return {start(){},entered(){},left(){}};
  let url;
  try{
    const parsed=new URL(base);
    if(parsed.protocol==='https:'&&!parsed.username&&!parsed.password)url=parsed.origin;
  }catch{}
  const path='/telegram/ananas';
  const secret=createHmac('sha256',token).update('ANANAS/telegram/webhook/v1').digest('hex');
  const recent=new Map(),updates=new Map();
  const validOwner=/^[1-9]\d{0,15}$/.test(ownerId);
  async function api(method,body){
    const res=await fetcher('https://api.telegram.org/bot'+token+'/'+method,{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),
      redirect:'error',signal:AbortSignal.timeout(8000)
    });
    const data=await res.json();
    if(!res.ok||!data.ok){
      const err=Error('Telegram API');
      err.code=Number(data.error_code||res.status);
      err.retry=Number(data.parameters?.retry_after);
      throw err;
    }
    return data.result;
  }
  function report(method,e){
    console.warn('Telegram · '+method+' · '+(e.code||'нет ответа'));
  }
  function button(){
    return url?{reply_markup:{inline_keyboard:[[{text:'🍍 Открыть ANANAS',web_app:{url:url+'/'}}]]}}:{};
  }
  async function start(){
    if(!validOwner)console.warn('Telegram · проверьте ADMIN_TELEGRAM_ID');
    if(!url){console.warn('Telegram · для /start нужен PUBLIC_APP_URL или RENDER_EXTERNAL_URL');return}
    for(let n=0;n<3;n++){
      try{
        const hook=await api('getWebhookInfo',{});
        if(hook.url&&hook.url!==url+path){
          console.warn('Telegram · уже подключён другой webhook. /start не переназначен.');
          return;
        }
        await api('setWebhook',{url:url+path,secret_token:secret,allowed_updates:['message']});
        console.log('Telegram · /start подключён');
        return;
      }catch(e){
        report('webhook',e);
        if(n<2)await sleep(3000*(n+1));
      }
    }
  }
  function authenticate(req,res,next){
    const key=Buffer.from(req.get('X-Telegram-Bot-Api-Secret-Token')||'');
    if(key.length!==secret.length||!timingSafeEqual(key,Buffer.from(secret)))return res.sendStatus(403);
    next();
  }
  if(url)app.post(path,authenticate,require('express').json({limit:'256kb'}),async(req,res)=>{
    const update=req.body,m=update?.message;
    if(!Number.isSafeInteger(update?.update_id)||m?.chat?.type!=='private'||!Number.isSafeInteger(m.chat.id)||
       m.chat.id!==m.from?.id||m.from.is_bot||!/^\/start(?:@[a-z0-9_]+)?(?:\s|$)/i.test(m.text||''))return res.sendStatus(200);
    const id=update.update_id;
    if(!updates.has(id)){
      const job=api('sendMessage',{chat_id:m.chat.id,text:welcome,...button()}).then(()=>200,e=>{
        report('приветствие',e);
        if(e.code===403||e.code===400)return 200;
        updates.delete(id);
        return 503;
      });
      updates.set(id,job);
      if(updates.size>2048)updates.delete(updates.keys().next().value);
    }
    res.sendStatus(await updates.get(id));
  });
  let tail=Promise.resolve();
  function entered(user,first,count){
    if(!validOwner||user.id===ownerId)return;
    const last=recent.get(user.id);
    recent.delete(user.id);
    if(!first&&last!=null&&now()-last<30000)return;
    const name=user.name.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' ').trim();
    const handle=/^[a-z0-9_]{1,32}$/i.test(user.username||'')?' @'+user.username:'';
    const text=[first?'🍍 Новый игрок впервые открыл ANANAS':'🟢 Игрок в сети',name+handle,'ID '+user.id,'Сейчас онлайн · '+count].join('\n');
    const data={chat_id:ownerId,text,link_preview_options:{is_disabled:true}};
    tail=tail.then(async()=>{
      try{await api('sendMessage',data)}
      catch(e){
        if(e.code!==429)throw e;
        await sleep(1000*(e.retry||2));await api('sendMessage',data);
      }
    }).catch(e=>report('уведомление',e)).then(()=>sleep(1050));
    return tail;
  }
  function left(id){
    if(!validOwner||id===ownerId)return;
    recent.set(id,now());
    for(const [key,at] of recent){
      if(now()-at<30000)break;
      recent.delete(key);
    }
  }
  return {start,entered,left};
}
module.exports={install};
