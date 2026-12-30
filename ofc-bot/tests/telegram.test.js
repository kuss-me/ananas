'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {install}=require('../src/telegram');
const express=require('express');
const {openStore}=require('../src/store');
function fixture(hook=''){
  const app=express(),calls=[];
  let time=0;
  const bot=install(app,{token:'123:example',ownerId:'42',base:'https://example.org',
    now:()=>time,sleep:async()=>{},fetcher:async(url,params)=>{
      const method=url.split('/').at(-1);
      calls.push({method,...JSON.parse(params.body)});
      return {ok:true,json:async()=>({ok:true,result:method==='getWebhookInfo'?{url:hook}:true})};
    }});
  return {app,calls,bot,advance:ms=>time+=ms};
}
test('Start in a private chat, webhook verification, duplicates and group messages',async t=>{
  const {app,bot,calls}=fixture();
  await bot.start();
  const hook=calls[1];
  assert.equal(hook.method,'setWebhook');
  assert.equal(hook.url,'https://example.org/telegram/ananas');
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  async function send(key,chat='private',text='/start invite',update_id=10){
    const res=await fetch('http://127.0.0.1:'+server.address().port+'/telegram/ananas',{
      method:'POST',headers:{'content-type':'application/json','X-Telegram-Bot-Api-Secret-Token':key},
      body:JSON.stringify({update_id,message:{text,chat:{type:chat,id:7},from:{id:7}}})
    });
    return res.status;
  }
  assert.equal(await send('bad'),403);
  assert.equal(await send(hook.secret_token,'group'),200);
  assert.equal(await send(hook.secret_token,'private','/startled'),200);
  assert.equal(calls.length,2);
  assert.equal(await send(hook.secret_token),200);
  assert.equal(await send(hook.secret_token),200);
  assert.equal(calls.length,3);
  assert.equal(calls[2].chat_id,7);
  assert.equal(calls[2].reply_markup.inline_keyboard[0][0].web_app.url,'https://example.org/');
  assert.match(calls[2].text,/Блэкджек/);
});
test('Existing external webhook is preserved',async()=>{
  const {bot,calls}=fixture('https://elsewhere.example/start');
  await bot.start();
  assert.equal(calls.length,1);
});
test('Notifications to owner only, new users and reconnect grace',async()=>{
  const {bot,calls,advance}=fixture();
  const user={id:'7',name:'Артём',username:'player_one',photo:''};
  const store=openStore(':memory:');
  try{
    await bot.entered({id:'42'},true,1);
    await bot.entered(user,store.identify(user),2);
    assert.equal(calls.length,1);
    assert.match(calls[0].text,/Новый игрок/);
    assert.match(calls[0].text,/@player_one/);
    bot.left(user.id);advance(20000);
    await bot.entered(user,store.identify(user),2);
    assert.equal(calls.length,1);
    bot.left(user.id);advance(31000);
    await bot.entered(user,store.identify(user),3);
    assert.equal(calls.length,2);
    assert.equal(calls[1].chat_id,'42');
    assert.match(calls[1].text,/Игрок в сети/);
  }finally{store.close()}
});
