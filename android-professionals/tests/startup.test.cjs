// Run with node --test android-professionals/tests/startup.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const script = fs.readFileSync(path.join(__dirname, '../app/src/main/nativeAssets/native.js'), 'utf8');

function startup() {
  const signals = [], frames = [], observers = [];
  const state = {now:0, text:'', input:false, fallback:false, loader:false, boot:false};
  let tick;
  const root = {
    get innerText() { return state.text; },
    querySelector(selector) {
      if (selector.includes('fallback')) return state.fallback ? {} : null;
      if (selector.includes('route-loading')) return state.loader ? {} : null;
      return state.input ? {} : null;
    }
  };
  const bridge = {postMessage:raw => signals.push(JSON.parse(raw).action)};
  const window = {ProPulseAndroid:bridge};
  vm.runInNewContext(script, {
    window, top:window, Date:{now:()=>state.now},
    document:{
      getElementById:id => id === 'root' ? root : (state.boot ? {} : null),
      querySelectorAll:()=>[]
    },
    MutationObserver:class {
      constructor(fn){ this.fn=fn; this.active=true; observers.push(this); }
      observe(){}
      disconnect(){ this.active=false; }
    },
    requestAnimationFrame(fn){ frames.push(fn); },
    setInterval(fn){ tick=fn; }
  });
  return {
    state, signals,
    tick:()=>tick(),
    ack:()=>bridge.onmessage({data:'{"action":"readyAck"}'}),
    mutate:()=>observers.filter(o=>o.active).forEach(o=>o.fn([{addedNodes:[]}])),
    frame:()=>frames.splice(0).forEach(fn=>fn()),
    pendingFrames:()=>frames.length
  };
}

test('startup retries a dropped signal, stops after acknowledgement and recovers from blank', () => {
  const app=startup();
  app.state.fallback=true;
  app.state.text='Placeholder';
  app.frame();
  app.tick();
  assert.deepEqual(app.signals, []);
  app.state.fallback=false;
  app.state.text='';
  app.state.input=true;
  app.mutate();
  app.frame();
  assert.deepEqual(app.signals, ['ready']);
  app.tick();
  assert.deepEqual(app.signals, ['ready','ready']);
  app.ack();
  app.tick();
  assert.equal(app.signals.length, 2);
  app.state.input=false;
  app.tick();
  app.state.now += 15000;
  app.tick();
  app.tick();
  app.state.text='Sign in';
  app.tick();
  assert.deepEqual(app.signals, ['ready','ready','blank','ready']);
});

test('startup coalesces React mutations into one check per frame', () => {
  const app=startup();
  app.frame();
  app.state.text='Sign in';
  for(let n=0;n<40;n++)app.mutate();
  assert.equal(app.pendingFrames(),1);
  assert.deepEqual(app.signals,[]);
  app.frame();
  assert.deepEqual(app.signals,['ready']);
});

test('transient route and boot loaders stay covered, with a bounded wait', () => {
  for (const loading of ['loader','boot']) {
    const app=startup();
    app.state.text='Loading';
    app.state[loading]=true;
    app.frame();
    app.state.now=2499;
    app.tick();
    assert.deepEqual(app.signals,[]);
    app.state.now=2500;
    app.tick();
    assert.deepEqual(app.signals,['ready']);
    app.ack();
    app.tick();
    assert.deepEqual(app.signals,['ready']);
  }
});

test('a completed route can be shown immediately without waiting for the loader timeout', () => {
  const app=startup();
  app.state.text='Loading';
  app.state.loader=true;
  app.frame();
  app.state.now=200;
  app.state.loader=false;
  app.state.text='Sign in';
  app.mutate();
  app.frame();
  assert.deepEqual(app.signals,['ready']);
});

test('an acknowledgement received while blank does not suppress recovery', () => {
  const app=startup();
  app.state.text='Sign in';
  app.frame();
  app.state.text='';
  app.tick();
  app.ack();
  app.state.text='Account';
  app.tick();
  assert.deepEqual(app.signals,['ready','ready']);
});
