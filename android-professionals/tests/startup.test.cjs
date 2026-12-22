// Run with node --test android-professionals/tests/startup.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const script = fs.readFileSync(path.join(__dirname, '../app/src/main/nativeAssets/native.js'), 'utf8');

test('startup retries a dropped signal, stops after acknowledgement and recovers from blank', () => {
  const signals = [];
  let tick, mutation, now = 0;
  const root = {innerText:'Placeholder', querySelector: selector => selector.includes('fallback')};
  const bridge = {postMessage:raw => signals.push(JSON.parse(raw).action)};
  const window = {ProPulseAndroid:bridge};
  vm.runInNewContext(script, {
    window, top:window, Date:{now:()=>now},
    document:{getElementById:()=>root, addEventListener(){}},
    MutationObserver:class {
      constructor(fn){ mutation=fn; }
      observe(){}
      disconnect(){ mutation=null; }
    },
    setInterval(fn){ tick=fn; }
  });
  tick();
  assert.deepEqual(signals, []);
  root.innerText='';
  root.querySelector = selector => selector.includes('input');
  mutation();
  assert.equal(mutation, null);
  assert.deepEqual(signals, ['ready']);
  tick();
  assert.deepEqual(signals, ['ready','ready']);
  bridge.onmessage({data:'{"action":"readyAck"}'});
  tick();
  assert.equal(signals.length, 2);
  root.querySelector = () => null;
  tick();
  now += 15000;
  tick();
  tick();
  root.innerText='Sign in';
  tick();
  assert.deepEqual(signals, ['ready','ready','blank','ready']);
});
