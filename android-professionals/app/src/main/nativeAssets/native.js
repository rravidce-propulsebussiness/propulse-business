(() => {
  if (window !== top || !window.ProPulseAndroid) return;
  const bridge = window.ProPulseAndroid;
  const send = data => bridge.postMessage(JSON.stringify(data));
  // Signal first render independently of slow images or third-party scripts.
  let acknowledged = false, rendered = false, blankSince = Date.now(), warned = false;
  function checkPage() {
    const root = document.getElementById('root');
    const visible = root && !root.querySelector('[data-seo-static-fallback]') && (root.innerText.trim() || root.querySelector('input,button,canvas,video'));
    if (visible && !acknowledged) {
      firstRender.disconnect();
      rendered = true;
      warned = false;
      send({action:'ready'});
    } else if (!visible && rendered) {
      acknowledged = false;
      rendered = false;
      blankSince = Date.now();
    } else if (!visible && !warned && Date.now() - blankSince > 14000) {
      warned = true;
      send({action:'blank'});
    }
  }
  // Watch the initial mount even if a subresource delays the load events.
  const firstRender = new MutationObserver(checkPage);
  firstRender.observe(document, {childList:true, subtree:true, characterData:true});
  document.addEventListener('DOMContentLoaded',checkPage);
  // Repeat until Android confirms it actually dismissed the overlay.
  setInterval(checkPage,1000);
  let auth, pending;
  function finish(message) {
    if (!pending) return;
    clearTimeout(pending.timer);
    pending.button.disabled = false;
    pending.status.textContent = message;
    pending = null;
  }
  bridge.onmessage = event => {
    const response = JSON.parse(event.data);
    if (response.action === 'readyAck') { acknowledged = rendered; return; }
    if (response.request) { window.ppReply?.(response); return; }
    const { state, token, error } = response;
    if (!pending || pending.state !== state) return;
    if (!pending.button.isConnected || pending.url !== location.href || error === 'cancelled') return finish('');
    try {
      const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (claims.nonce !== state) throw Error();
    } catch {
      return finish(error === 'missing' ? 'Add a Google account to this phone.' : 'Google sign-in failed. Please try again.');
    }
    const callback = pending.callback;
    finish('');
    callback({ credential: token });
  };
  // The website owns account verification, session cookies and role navigation.
  window.google ??= {};
  window.google.accounts ??= {};
  window.google.accounts.id = {
    initialize(options) { auth = options; },
    renderButton(slot, options) {
      const button = document.createElement('button');
      button.type = 'button';
      button.style.cssText = 'background:white;color:#202124;border:1px solid #dadce0;border-radius:4px;height:42px;font:500 14px sans-serif;width:100%;max-width:'+options.width+'px';
      button.innerHTML = '<b style="color:#4285f4;font-size:18px;margin-right:12px">G</b>Continue with Google';
      const status = document.createElement('div');
      status.setAttribute('role','status');
      button.onclick = () => {
        if (pending && !pending.button.isConnected) finish('');
        if (pending || !auth) return;
        const state = Array.from(crypto.getRandomValues(new Uint8Array(32)), b=>b.toString(16).padStart(2,'0')).join('');
        button.disabled = true;
        status.textContent = '';
        pending = {state, button, status, callback:auth.callback, url:location.href,
          timer:setTimeout(()=>finish('Sign-in expired. Please try again.'),300000)};
        send({action:'google', state, clientId:auth.client_id});
      };
      slot.replaceChildren(button,status);
    }
  };
})();
