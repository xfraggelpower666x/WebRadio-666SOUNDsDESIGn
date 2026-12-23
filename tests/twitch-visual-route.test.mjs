import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import workerHandler from '../worker.js';

const worker=fs.readFileSync('worker.js','utf8');
const legacy=fs.readFileSync('workers/webradio-666soundsdesign-worker/worker.js','utf8');
const root=fs.readFileSync('TWITCH/index.html','utf8');
const pub=fs.readFileSync('public/TWITCH/index.html','utf8');

test('twitch worker mirror stays byte-identical',()=>assert.equal(worker,legacy));
test('twitch visual root/public mirror stays byte-identical',()=>assert.equal(root,pub));
test('twitch route is additive',()=>{
  assert.match(worker,/isTwitchPlayerPath/);
  assert.match(worker,/proxyTwitchStream/);
});
test('twitch stream tries configured sources before deduplicated fallbacks',async()=>{
  const configured='https://configured.example/stream';
  const primary='https://my.idjstream.com:8686/stream';
  const fallback='http://my.idjstream.com:8686/stream';
  const named='https://my.idjstream.com/666soundsdesign/stream';
  const env={ASSETS:{async fetch(){
    return Response.json({primaryStreams:[configured,primary]});
  }}};
  const ctx={waitUntil(){},passThroughOnException(){}};
  const request=path=>new Request(`https://radio.test${path}`);
  const status=await workerHandler.fetch(request('/api/runtime-config/status'),env,ctx);
  assert.equal((await status.json()).source,'asset');
  const attempted=[];
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async url=>{
    attempted.push(url);
    return url===named ? new Response('audio') : new Response(null,{status:502});
  };
  try{
    const response=await workerHandler.fetch(request('/TWITCH/stream'),env,ctx);
    assert.equal(response.status,200);
    assert.equal(await response.text(),'audio');
    assert.equal(response.headers.get('x-active-stream-target'),'twitch-3');
    assert.deepEqual(attempted,[configured,primary,fallback,named]);
  }finally{
    globalThis.fetch=originalFetch;
  }
});
test('twitch visual has autoplay, nowplaying and audio-reactive analyser',()=>{
  assert.match(root,/<audio[^>]+autoplay/);
  assert.match(root,/\/api\/nowplaying/);
  assert.match(root,/createAnalyser\(\)/);
  assert.match(root,/requestAnimationFrame/);
  assert.match(root,/laser-h/);
  assert.match(root,/laser-v/);
  assert.match(root,/class="reactor/);
  assert.match(root,/\/TWITCH\/background\.jpg/);
});

test('twitch background asset exists in root/public and stays byte-identical',()=>{
  const rootPath='TWITCH/background.jpg';
  const publicPath='public/TWITCH/background.jpg';
  assert.equal(fs.existsSync(rootPath),true,'missing TWITCH/background.jpg');
  assert.equal(fs.existsSync(publicPath),true,'missing public/TWITCH/background.jpg');
  const a=fs.readFileSync(rootPath);
  const b=fs.readFileSync(publicPath);
  assert.ok(a.length>100000,'twitch background unexpectedly small');
  assert.equal(Buffer.compare(a,b),0,'twitch background mirrors differ');
});

test('twitch autoplay unlock separates browser permission from stream recovery',()=>{
  assert.match(root,/NotAllowedError/);
  assert.match(root,/audio-unlock/);
  assert.match(root,/document\.addEventListener\('pointerdown',onGesture/);
  assert.match(root,/document\.addEventListener\('keydown',onGesture/);
  assert.match(root,/awaitingGesture/);
  assert.match(root,/TWITCH · STREAM RECOVERY/);
  assert.doesNotMatch(root,/TWITCH · AUTOPLAY RETRY/);
});
