// 666STREAM: gezielte Regression der bestehenden LYVRA Pegelbruecke (keine simulierten Live-PASS).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const bridge = readFileSync(new URL('../public/js/audio-levels.js', import.meta.url), 'utf8');
const player = readFileSync(new URL('../public/embed/miniplayer.html', import.meta.url), 'utf8');
function fixture() {
  const messages=[], handlers={}; let now=1000;
  const parent={ postMessage:(data, origin)=>messages.push({data,origin}) };
  const audio={paused:false,readyState:4,volume:0.75,muted:false,addEventListener(){}};
  const window={parent,addEventListener:(type,fn)=>handlers[type]=fn};
  const document={hidden:false,getElementById:()=>audio,addEventListener:(type,fn)=>handlers[type]=fn};
  vm.runInNewContext(bridge,{window,document,performance:{now:()=>now},Set,Object,Number,Math});
  return {window,document,parent,audio,messages,handlers,tick:()=>{now+=75},subscribe(origin='https://weblyvra.666soundsdesign-broadcaster.com'){handlers.message({source:parent,origin,data:{type:'lyvra:audio:subscribe',version:1,enabled:true}})}};
}
test('subscribe: nur erlaubte Parent-Origin und v1, initialer Null-Handshake',()=>{
 const x=fixture();x.subscribe('https://attacker.invalid');assert.equal(x.messages.length,0);
 x.handlers.message({source:{},origin:'https://weblyvra.666soundsdesign-broadcaster.com',data:{type:'lyvra:audio:subscribe',version:1,enabled:true}});assert.equal(x.messages.length,0);
 x.subscribe();assert.equal(x.messages.length,1);assert.equal(x.messages[0].data.playing,false);
});
test('echtes laufendes Analyser-Signal sendet endliche 0..1 Baender',()=>{
 const x=fixture();x.subscribe();x.tick();
 x.window.S666AudioLevels.publish(x.audio,{fftSize:128},Uint8Array.from({length:64},()=>100),48000,'running');
 const last=x.messages.at(-1).data;assert.equal(last.playing,true);
 for(const band of ['bass','mid','high','energy'])assert.ok(last[band]>=0&&last[band]<=1);
 assert.ok(last.sequence>x.messages[0].data.sequence);
});
test('suspended AudioContext erzeugt niemals playing:true',()=>{
 const x=fixture();x.subscribe();x.tick();x.window.S666AudioLevels.publish(x.audio,{fftSize:128},Uint8Array.from({length:64},()=>150),48000,'suspended');
 assert.equal(x.messages.at(-1).data.playing,false);assert.equal(x.window.S666AudioLevels.getDiagnostics().lastGenuinePublish,0);
});
test('fehlender Analyser und Stummschaltung erzeugen keine erfundenen Pegel',()=>{
 const x=fixture();x.subscribe();x.tick();x.window.S666AudioLevels.publish(x.audio,null,null,48000,'running');assert.equal(x.messages.at(-1).data.playing,false);
 x.tick();x.audio.muted=true;x.window.S666AudioLevels.publish(x.audio,{fftSize:128},new Uint8Array(64).fill(150),48000,'running');
 assert.equal(x.messages.at(-1).data.playing,false);assert.equal(x.messages.at(-1).data.energy,0);
});
test('Sichtbarkeitstop sendet Nullstatus',()=>{
 const x=fixture();x.subscribe();x.document.hidden=true;x.handlers.visibilitychange();assert.equal(x.messages.at(-1).data.playing,false);
});
test('Player initialisiert Graph vor await play und resümiert bei visibility/pageshow',()=>{
 const playStart=player.indexOf('async function play()'),graph=player.indexOf('enableVisualizer()',playStart),awaitPlay=player.indexOf('await audio.play()',playStart);
 assert.ok(playStart>=0&&graph>playStart&&graph<awaitPlay);
 assert.match(player,/window\.addEventListener\('pageshow'/);
 assert.match(player,/document\.addEventListener\('visibilitychange',[^\n]*enableVisualizer\(\)/);
 assert.match(player,/audioContext\?\.state==='running'/);
});

// Gleiche WebAudio-CORS-Voraussetzung wie Hauptplayer und VELUNA.
test('MiniPlayer nutzt CORS-fähiges einziges Audioelement vor MediaElementSource',()=>{
 const elements=[...player.matchAll(/<audio\b[^>]*\bid="radio"[^>]*>/g)];
 assert.equal(elements.length,1);
 assert.match(elements[0][0],/\bcrossorigin="anonymous"/);
 assert.match(elements[0][0],/\bplaysinline\b/);
 assert.ok(player.indexOf(elements[0][0]) < player.indexOf('window.S666AudioLevels?.publish'));
});

// iPhone diagnostics are observational, local and reuse the existing EQ panel.
test('iOS diagnosis shows real WebAudio and bridge states without another audio player',()=>{
 assert.match(player,/id="miniAudioDiag"/);
 assert.match(player,/audioContext\?\.state\|\|'unavailable'/);
 assert.match(player,/S666AudioLevels\?\.getDiagnostics/);
 assert.match(player,/lastGenuinePublish/);
 assert.match(player,/centralAudioError/);
 assert.match(player,/if\(soundPanel\.hidden\)/);
 assert.equal([...player.matchAll(/<audio\b/g)].length,1);
});

test('MiniPlayer reaktiviert echten Analyser bei AudioContext statechange ohne neue Quelle',()=>{
 assert.match(player,/function onVisualContextStateChange\(\)\{if\(audioContext\?\.state==='running'\)startVisualizer\(\);?\}/);
 assert.match(player,/audioContext\.addEventListener\('statechange',onVisualContextStateChange\)/);
 assert.match(player,/visualContextObserved!==audioContext/);
 assert.match(player,/visualContextObserved\?\.removeEventListener\?\.\('statechange',onVisualContextStateChange\)/);
 assert.equal([...player.matchAll(/<audio\b/g)].length,1);
});

test('MiniPlayer mobile FFT resolves 30-250Hz band and measures real waveform',()=>{
 assert.match(player,/analyser\.fftSize=1024/);
 assert.match(player,/timeDomainData=new Uint8Array\(analyser\.fftSize\)/);
 assert.match(player,/analyser\.getByteTimeDomainData\(timeDomainData\)/);
 assert.match(player,/lastFrequencyPeak=frequencyData\.reduce/);
 assert.match(player,/lastWaveformRms=Math\.sqrt/);
 assert.match(player,/fftPeak=/);
 assert.match(player,/waveRms=/);
 assert.equal([...player.matchAll(/<audio\b/g)].length,1);
 const width=48000/1024;
 assert.ok(Math.ceil(250/width)-Math.floor(30/width)>1);
});

test('iPhone zero-sample WebAudio frames never masquerade as genuine signal',()=>{
 const x=fixture();x.subscribe();x.tick();
 x.window.S666AudioLevels.publish(x.audio,{fftSize:1024},new Uint8Array(512),48000,'running');
 assert.equal(x.messages.at(-1).data.playing,false);
 assert.equal(x.messages.at(-1).data.energy,0);
 assert.equal(x.window.S666AudioLevels.getDiagnostics().lastGenuinePublish,0);
 assert.equal(x.window.S666AudioLevels.getDiagnostics().silentFrameCount,1);
 x.tick();
 x.window.S666AudioLevels.publish(x.audio,{fftSize:1024},new Uint8Array(512).fill(80),48000,'running');
 assert.equal(x.messages.at(-1).data.playing,true);
 assert.ok(x.window.S666AudioLevels.getDiagnostics().lastGenuinePublish>0);
});

test('zero frequency bins recover genuine FFT bands from a non-silent analyser waveform',()=>{
 const x=fixture();x.subscribe();x.tick();
 const frequencyData=new Uint8Array(512);
 const waveform=Uint8Array.from({length:1024},(_,i)=>Math.round(128+60*Math.sin(2*Math.PI*9*i/1024)));
 assert.equal(x.window.S666AudioLevels.recoverFrequencyData(frequencyData,waveform),true);
 assert.ok(frequencyData.some(value=>value>0));
 x.window.S666AudioLevels.publish(x.audio,{fftSize:1024},frequencyData,48000,'running');
 assert.equal(x.messages.at(-1).data.playing,true);
 assert.ok(x.messages.at(-1).data.energy>0);
 assert.ok(x.messages.at(-1).data.mid>x.messages.at(-1).data.bass);
});

test('quiet broadband waveform recovery uses the analyser decibel range',()=>{
 const x=fixture();x.subscribe();x.tick();
 assert.match(player,/recoverFrequencyData\(frequencyData,timeDomainData,analyser\.minDecibels,analyser\.maxDecibels\)/);
 const frequencyData=new Uint8Array(512);
 let state=0x12345678;
 const waveform=Uint8Array.from({length:1024},()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return 128+(state&1?1:-1)});
 assert.equal(x.window.S666AudioLevels.recoverFrequencyData(frequencyData,waveform,-92,-18),true);
 assert.ok(frequencyData.some(value=>value>0));
 x.window.S666AudioLevels.publish(x.audio,{fftSize:1024},frequencyData,48000,'running');
 assert.equal(x.messages.at(-1).data.playing,true);
 assert.ok(x.messages.at(-1).data.energy>0);
});

test('waveform recovery rejects DC-offset-only frames as silence',()=>{
 const frequencyData=new Uint8Array(512);
 const waveform=new Uint8Array(1024).fill(127);
 assert.equal(fixture().window.S666AudioLevels.recoverFrequencyData(frequencyData,waveform),false);
 assert.equal(frequencyData.some(value=>value>0),false);
});

test('waveform recovery keeps analyser silence at zero and does not replace existing FFT data',()=>{
 const x=fixture();
 const frequencyData=new Uint8Array(512);
 assert.equal(x.window.S666AudioLevels.recoverFrequencyData(frequencyData,new Uint8Array(1024).fill(128)),false);
 assert.equal(frequencyData.some(value=>value>0),false);
 frequencyData[4]=27;
 assert.equal(x.window.S666AudioLevels.recoverFrequencyData(frequencyData,new Uint8Array(1024).fill(220)),false);
 assert.equal(frequencyData[4],27);
});

test('synthetic fallback has its own message type and never impersonates real audio',()=>{
 const x=fixture();x.subscribe();x.tick();
 const realZero=new Uint8Array(512);
 x.window.S666AudioLevels.publish(x.audio,{fftSize:1024},realZero,48000,'running');
 assert.equal(x.messages.at(-1).data.type,'lyvra:audio:levels');
 assert.equal(x.messages.at(-1).data.playing,false);
 x.window.S666AudioLevels.publishVisualFallback({bass:.25,mid:.31,high:.2,energy:.26});
 const fallback=x.messages.at(-1);
 assert.equal(fallback.data.type,'lyvra:audio:visual-fallback');
 assert.equal(fallback.data.mode,'synthetic');
 assert.equal(fallback.origin,'https://weblyvra.666soundsdesign-broadcaster.com');
 x.window.S666AudioLevels.publishVisualFallback({bass:2,mid:.31,high:.2,energy:.26});
 assert.equal(x.messages.length,3);
});
test('MiniPlayer visual fallback is opt-in only while playing and silent for 1.2 seconds',()=>{
 assert.match(player,/function renderVisualFallback\(\)/);
 assert.match(player,/visualMode=active\?'synthetic':'idle'/);
 assert.match(player,/performance\.now\(\)-silentSince>1200/);
 assert.match(player,/publishVisualFallback/);
 assert.match(player,/synthetic = display only/);
 assert.equal([...player.matchAll(/<audio\b/g)].length,1);
});
test('main mobile visual fallback remains explicitly synthetic and respects actual playback',()=>{
 const main=readFileSync(new URL('../public/js/equalizer.js',import.meta.url),'utf8');
 assert.match(main,/synthetic = meterPolicy\?\.canSimulate\(audio, document\) === true/);
 assert.match(main,/publish\(level, level, synthetic \? 'synthetic' : 'unavailable'/);
 assert.match(main,/if \(!signalPresent && window\.S666AudioMeterPolicy\?\.isAppleMobile/);
 assert.match(main,/if \(!running\) return/);
});


test('Main iPhone consumes visual-only fallback consistently across EQ and all meter surfaces',()=>{
 const main=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 const phase10=readFileSync(new URL('../public/js/phase10-stability-iphone-panel-hud.js',import.meta.url),'utf8');
 const css=readFileSync(new URL('../public/css/mobile-patches.css',import.meta.url),'utf8');
 assert.match(main,/\(bus\.source==='real'\|\|bus\.source==='synthetic'\)/);
 assert.match(main,/meterbus-synthetic/);
 assert.match(main,/visual-fallback-v1/);
 assert.match(phase10,/bus\.source === "real" \|\| bus\.source === "synthetic"/);
 assert.match(phase10,/meterbus-synthetic-visual-only/);
 assert.match(css,/S666_MAIN_IPHONE_VISUAL_FALLBACK_WRITER_V1_20261023/);
 assert.match(css,/var\(--mff-eq-scale,var\(--eq-scale,\.075\)\)/);
 assert.match(css,/var\(--v,\.04\)/);
});
