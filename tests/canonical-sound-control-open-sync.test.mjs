import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root=fs.readFileSync('js/sound-control-overlay-v1.js','utf8');
const mirror=fs.readFileSync('public/js/sound-control-overlay-v1.js','utf8');
const equalizer=fs.readFileSync('js/equalizer.js','utf8');

test('sound-control root and public remain byte-identical',()=>assert.equal(root,mirror));

test('sound trigger follows canonical mobile controls and retains its desktop host',()=>{
  const listeners={};
  let observerCallback;
  const node=()=>({
    parentNode:null,
    children:[],
    classList:{toggle(){},remove(name){if(name==='is-hidden') opened=true;}},
    setAttribute(){},
    addEventListener(type,handler){this[type]=handler;},
    appendChild(child){
      if(child.parentNode) child.parentNode.children.splice(child.parentNode.children.indexOf(child),1);
      this.children.push(child); child.parentNode=this;
    }
  });
  let opened=false, mobile=null, button=null;
  const body=node(), desktop=node(), overlay=node();
  const document={
    body,
    readyState:'complete',
    documentElement:{getAttribute(){return null;},setAttribute(){}},
    querySelector(selector){
      if(selector==='#s666SoundControlButton') return button;
      if(selector==='#mffApp .mff-controls') return mobile;
      if(selector==='#s666SoundActionSlot') return desktop;
      if(selector==='#s666SoundControlOverlay') return overlay;
      return null;
    },
    createElement(){button=node(); return button;},
    dispatchEvent(){}
  };
  overlay.querySelector=()=>null;
  const window={innerWidth:390,addEventListener(type,handler){listeners[type]=handler;}};
  const context={window,document,localStorage:{getItem(){return null;}},MutationObserver:class{
    constructor(callback){observerCallback=callback;}
    observe(){}
  },CustomEvent:class{},setTimeout(){}};
  vm.runInNewContext(root,context);
  assert.equal(button.parentNode,desktop);
  mobile=node();
  observerCallback();
  assert.equal(button.parentNode,mobile);
  button.click({preventDefault(){},stopPropagation(){}});
  assert.equal(opened,true);
  const replacement=node();
  mobile=replacement;
  observerCallback();
  assert.equal(button.parentNode,replacement);
  window.innerWidth=1024;
  listeners.resize();
  assert.equal(button.parentNode,desktop);
});

test('open reads canonical EQ after cloning persisted overlay state',()=>{
  const start=root.indexOf('  function open(){');
  const end=root.indexOf('  function requestClose()',start);
  assert.ok(start>=0&&end>start);
  const block=root.slice(start,end);
  assert.ok(block.indexOf('draft = clone(state);') < block.indexOf('readEqFromDom();'));
  assert.match(block,/dirty = false;/);
  assert.doesNotMatch(block,/b\.selector|If user changed old EQ panel/);
});

test('sound control keeps the canonical five-band contract',()=>{
  for(const key of ['low','lowMid','mid','highMid','high']) assert.match(root,new RegExp('key:"'+key+'"'));
  assert.match(root,/window\.SMFPRealEq\.getState/);
  assert.match(root,/window\.SMFPRealEq\.setState/);
  assert.match(root,/s666:sound-eq/);
});

test('canonical audio graph remains owned by equalizer.js',()=>{
  assert.match(equalizer,/const SMFP_REAL_EQ_BANDS = \[/);
  assert.match(equalizer,/createMediaElementSource\(audio\)/);
  assert.match(equalizer,/window\.SMFPRealEq =/);
  assert.doesNotMatch(root,/new AudioContext|createMediaElementSource|createBiquadFilter|createAnalyser/);
});
