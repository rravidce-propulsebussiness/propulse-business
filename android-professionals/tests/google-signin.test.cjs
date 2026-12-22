// Run with node --test android-professionals/tests/google-signin.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { webcrypto } = require('node:crypto');
const script = fs.readFileSync(path.join(__dirname, '../app/src/main/nativeAssets/native.js'), 'utf8');

function app() {
  const requests = [], credentials = [], timers = new Map();
  let nextTimer = 0;
  const bridge = { postMessage: raw => requests.push(JSON.parse(raw)) };
  const window = { ProPulseAndroid: bridge };
  const location = { href: 'https://propulsetechnologies.online/login' };
  const element = () => ({
    style: {}, attributes: {}, isConnected: true, disabled: false, textContent: '',
    setAttribute(name, value) { this.attributes[name] = value; },
    replaceChildren(...children) { this.children = children; },
  });
  vm.runInNewContext(script, {
    window, top: window, location, crypto: webcrypto, atob,
    document: { createElement: element, querySelectorAll: () => [], getElementById: () => null },
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame() {}, setInterval() {},
    setTimeout(callback) { const id = ++nextTimer; timers.set(id, callback); return id; },
    clearTimeout(id) { timers.delete(id); },
  });
  const slot = element();
  window.google.accounts.id.initialize({
    client_id: '1061135132590-example.apps.googleusercontent.com',
    callback: response => credentials.push(response.credential),
  });
  window.google.accounts.id.renderButton(slot, { width: 360 });
  const [button, status] = slot.children;
  return {
    button, status, requests, credentials, location,
    start() { button.onclick(); return requests.at(-1); },
    reply(response) { bridge.onmessage({ data: JSON.stringify(response) }); },
    expire() { for (const callback of [...timers.values()]) callback(); },
    get activeTimers() { return timers.size; },
  };
}

const token = state => 'header.' + Buffer.from(JSON.stringify({ nonce: state })).toString('base64url') + '.signature';

test('native failures show a safe code, restore the button and allow a fresh manual retry', () => {
  const codes = {
    cancelled: 'G-CANCELLED', missing: 'G-NO-CREDENTIAL', interrupted: 'G-INTERRUPTED',
    unavailable: 'G-PROVIDER', unsupported: 'G-UNSUPPORTED', configuration: 'G-CONFIG',
    invalid_response: 'G-RESPONSE', failed: 'G-UNKNOWN',
  };
  for (const [error, code] of Object.entries(codes)) {
    const flow = app(), first = flow.start();
    assert.equal(flow.button.disabled, true);
    flow.reply({ state: first.state, token: '', error });
    assert.ok(flow.status.textContent.includes(code), error);
    assert.equal(flow.status.attributes['aria-live'], 'polite');
    assert.equal(flow.button.disabled, false);
    assert.equal(flow.activeTimers, 0);
    assert.equal(flow.credentials.length, 0);
    assert.equal(flow.requests.length, 1, 'Errors must not automatically reopen the account picker');
    const retry = flow.start();
    assert.notEqual(retry.state, first.state);
    assert.equal(flow.status.textContent, '');
    flow.reply({ state: retry.state, token: token(retry.state), error: '' });
    assert.equal(flow.credentials.length, 1);
    assert.equal(flow.button.disabled, false);
  }
});

test('unknown provider error text never reaches the page and is not treated as a credential', () => {
  for (const error of ['Provider failure for private@example.test', '__proto__', 'constructor']) {
    const flow = app(), attempt = flow.start();
    flow.reply({ state: attempt.state, token: token(attempt.state), error });
    assert.match(flow.status.textContent, /G-UNKNOWN/);
    assert.ok(!flow.status.textContent.includes(error));
    assert.equal(flow.credentials.length, 0);
  }
});

test('cancellation does not reopen the picker or accept a late result from the cancelled attempt', () => {
  const flow = app(), first = flow.start();
  flow.reply({ state: first.state, error: 'cancelled' });
  const retry = flow.start();
  flow.reply({ state: first.state, token: token(first.state), error: '' });
  assert.equal(flow.credentials.length, 0);
  assert.equal(flow.button.disabled, true);
  assert.equal(flow.requests.length, 2);
  flow.reply({ state: retry.state, token: token(retry.state), error: '' });
  flow.reply({ state: retry.state, token: token(retry.state), error: '' });
  assert.equal(flow.credentials.length, 1);
});

test('an unverified response shows its own code and never calls the website login handler', () => {
  for (const credential of ['', token('different-attempt')]) {
    const flow = app(), attempt = flow.start();
    flow.reply({ state: attempt.state, token: credential, error: '' });
    assert.match(flow.status.textContent, /G-RESPONSE/);
    assert.equal(flow.credentials.length, 0);
    assert.equal(flow.button.disabled, false);
  }
});

test('a timed-out account picker is retryable without accepting its later response', () => {
  const flow = app(), attempt = flow.start();
  flow.start();
  assert.equal(flow.requests.length, 1, 'Only one native picker request can be active');
  flow.expire();
  assert.match(flow.status.textContent, /G-TIMEOUT/);
  assert.equal(flow.button.disabled, false);
  assert.equal(flow.activeTimers, 0);
  flow.reply({ state: attempt.state, token: token(attempt.state), error: '' });
  assert.equal(flow.credentials.length, 0);
  const retry = flow.start();
  assert.notEqual(retry.state, attempt.state);
});

test('navigation or a removed button discards the result without logging in', () => {
  for (const leave of [flow => { flow.location.href += '?other-screen'; }, flow => { flow.button.isConnected = false; }]) {
    const flow = app(), attempt = flow.start();
    leave(flow);
    flow.reply({ state: attempt.state, token: token(attempt.state), error: '' });
    assert.equal(flow.credentials.length, 0);
    assert.equal(flow.activeTimers, 0);
  }
});
