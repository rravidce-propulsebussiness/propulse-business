(() => {
  if (window !== top || !window.ProPulseAndroid) return;
  const bridge = window.ProPulseAndroid;
  const send = data => bridge.postMessage(JSON.stringify(data));
  // Signal first render independently of slow images or third-party scripts.
  let acknowledged = false, rendered = false, blankSince = Date.now(), warned = false;
  function checkPage() {
    const root = document.getElementById('root');
    // Keep the native cover over transient route loaders, but allow slow routes
    // to expose their own loading state instead of blocking indefinitely.
    const loading = document.getElementById('propulse-boot-screen') ||
      root?.querySelector('.propulse-route-loading:not(.is-contained):not(.is-compact)');
    if (!rendered && loading && Date.now() - blankSince < 2500) return;
    const visible = root && !root.querySelector('[data-seo-static-fallback]') && (root.innerText.trim() || root.querySelector('input,button,canvas,video'));
    if (visible && !acknowledged) {
      startup.disconnect();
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
  // Coalesce React commits into one check per frame until first paint.
  let scheduled = false;
  const startup = new MutationObserver(scheduleCheck);
  function scheduleCheck() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      checkPage();
    });
  }
  startup.observe(document, {childList:true, subtree:true, characterData:true});
  scheduleCheck();
  // Retry until Android confirms that the rendered frame dismissed its cover.
  setInterval(checkPage,1000);
  let auth, pending;
  const googleErrors = {
    cancelled: 'Google sign-in was cancelled. Tap Continue with Google to try again. (G-CANCELLED)',
    missing: 'Google did not return a sign-in result. Try another account or use email sign-in. (G-NO-CREDENTIAL)',
    interrupted: 'Google sign-in was interrupted. Tap Continue with Google to try again. (G-INTERRUPTED)',
    unavailable: 'Google Play services is unavailable. Enable or update it, then try again. (G-PROVIDER)',
    unsupported: 'Google sign-in is unavailable on this device. Update Google Play services or use email sign-in. (G-UNSUPPORTED)',
    configuration: 'Google sign-in is not configured for this app version. Use email sign-in for now. (G-CONFIG)',
    invalid_response: 'Google’s sign-in response could not be verified. Please try again. (G-RESPONSE)',
    failed: 'Google sign-in could not finish. Try again or use email sign-in. (G-UNKNOWN)',
  };
  const googleFailure = code => Object.hasOwn(googleErrors, code) ? googleErrors[code] : googleErrors.failed;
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
    if (!pending.button.isConnected || pending.url !== location.href) return finish('');
    if (error) return finish(googleFailure(error));
    try {
      const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (claims.nonce !== state) throw Error();
    } catch {
      return finish(googleErrors.invalid_response);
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
      status.setAttribute('aria-live','polite');
      button.onclick = () => {
        if (pending && !pending.button.isConnected) finish('');
        if (pending || !auth) return;
        const state = Array.from(crypto.getRandomValues(new Uint8Array(32)), b=>b.toString(16).padStart(2,'0')).join('');
        button.disabled = true;
        status.textContent = '';
        pending = {state, button, status, callback:auth.callback, url:location.href,
          timer:setTimeout(()=>finish('Google sign-in timed out. Please try again. (G-TIMEOUT)'),300000)};
        send({action:'google', state, clientId:auth.client_id});
      };
      slot.replaceChildren(button,status);
    }
  };
})();

// Keep the native update check accessible before login and in every account menu.
(() => {
  if (window !== top || !window.ProPulseAndroid) return;
  const targets = [
    '.login-premium-signup', '.notification-popover-list',
    '.user-header-mobile-logout', '.lead-partner-sidebar-bottom',
    '.admin-nav', '.notifications-hero'
  ].join(',');
  const addControls = () => {
    document.querySelectorAll(targets).forEach(el => {
      const host = el.parentElement;
      if (!host || host.querySelector(':scope > [data-pp-updater]')) return;
      if (el.matches('.notifications-hero') && host.querySelector('[aria-label="On this phone"]')) return;
      const btn = document.createElement('button');
      btn.type='button';
      btn.dataset.ppUpdater='true';
      btn.textContent='Check for updates';
      btn.style.cssText='display:flex;align-items:center;justify-content:center;gap:10px;box-sizing:border-box;width:100%;flex:none;min-height:44px;margin:6px 0;padding:9px 12px;border:1px solid #c1d5e3;border-radius:12px;background:#eff7fc;color:#123c55;font:600 14px system-ui;cursor:pointer';
      const version=document.createElement('small');
      version.textContent='v7.0.4';
      version.style.cssText='font:500 12px system-ui;color:#426881';
      btn.append(version);
      btn.onclick=event=>{
        event.preventDefault();
        event.stopPropagation();
        if(btn.disabled)return;
        btn.disabled=true;
        btn.firstChild.nodeValue='Checking…';
        window.ProPulseAndroid.postMessage(JSON.stringify({action:'updates'}));
        setTimeout(()=>{btn.disabled=false;btn.firstChild.nodeValue='Check for updates'},1800);
      };
      host.insertBefore(btn,el);
    });
  };
  let pending=false;
  const refresh=()=>{
    if(pending)return;
    pending=true;
    requestAnimationFrame(()=>{pending=false;addControls()});
  };
  new MutationObserver(records=>{
    if(records.some(r=>Array.from(r.addedNodes).some(n=>n.nodeType===1 && (n.matches(targets)||n.querySelector(targets)))))refresh();
  }).observe(document,{childList:true,subtree:true});
  refresh();
})();
