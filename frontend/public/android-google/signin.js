'use strict';
(() => {
 const $=id=>document.getElementById(id), status=$('status'), host='https://propulsetechnologies.online';
 const decode=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
 const encode=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
 const utf8=s=>new TextEncoder().encode(s);
 const params=new URLSearchParams(location.hash.slice(1)), state=params.get('state'), pub=params.get('key');
 // The fragment is never sent to the server or as a referrer. Remove it from history before loading Google.
 history.replaceState(null,'',location.pathname);
 const valid=typeof state==='string'&&/^[a-f0-9]{64}$/.test(state)&&typeof pub==='string'&&/^[A-Za-z0-9_-]{350,450}$/.test(pub)
  &&params.getAll('state').length===1&&params.getAll('key').length===1&&[...params.keys()].length===2;
 let busy=false, complete=false;
 async function handle(result){
  if(busy||complete)return;busy=true;
  try{
   const token=result?.credential;
   if(typeof token!=='string'||token.length>10000||!/^[-\w]+\.[-\w]+\.[-\w]+$/.test(token))throw new Error('Invalid credential');
   const payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(decode(token.split('.')[1])));
   if(payload.nonce!==state)throw new Error('Invalid sign-in attempt');
   const rsa=await crypto.subtle.importKey('spki',decode(pub),{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
   const aes=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt']);
   const wrapped=await crypto.subtle.encrypt({name:'RSA-OAEP'},rsa,await crypto.subtle.exportKey('raw',aes));
   const iv=crypto.getRandomValues(new Uint8Array(12));
   const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:utf8('propulse-professionals-google-v1:'+state)},aes,utf8(token));
   const envelope=[state,encode(wrapped),encode(iv),encode(cipher)].join('.');
   const link=host+'/android-google/return.html#'+envelope;
   $('returnApp').href=link;$('returnText').value=link;
   $('copyReturn').onclick=async()=>{try{await navigator.clipboard.writeText(link);status.textContent='Encrypted return link copied. Paste it in the ProPulse app.'}catch{$('returnText').hidden=false;$('returnText').select();status.textContent='Select and copy the encrypted link.'}};
   $('returnSection').hidden=false;$('googleButton').hidden=true;status.textContent='Google sign-in complete. Return to ProPulse to finish.';complete=true;
  }catch{status.textContent='Could not complete sign-in. Try again, or return to the app and restart.'}
  finally{busy=false}
 }
 window.addEventListener('load',async()=>{
  if(location.origin!==host||!valid||!crypto.subtle){status.textContent='Open this page using Continue with Google in the ProPulse Professionals app.';return}
  try{
   const response=await fetch('/api/auth/google/config',{credentials:'omit',cache:'no-store',redirect:'error'});
   if(!response.ok)throw new Error('Unavailable');
   const config=await response.json();
   if(!/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(config.clientId||'')||!window.google?.accounts?.id)throw new Error('Unavailable');
   window.google.accounts.id.initialize({client_id:config.clientId,callback:handle,nonce:state,auto_select:false,ux_mode:'popup'});
   window.google.accounts.id.renderButton($('googleButton'),{theme:'outline',size:'large',width:280,text:'continue_with'});
   status.textContent='Sign in with Google to continue.';
  }catch{status.textContent='Google sign-in is temporarily unavailable. Return to the app and try again.'}
 });
})();
