'use strict';
const $=id=>document.getElementById(id), main=$('main'), nav=$('nav'), modal=$('modal'), mc=$('modalContent');
let user=null, tab='leads', epoch=0, balance=null, membership=null, options=null, accounts=[], accountLoadError=false, page=1, filters={search:'',industryId:'',cityId:''}, refs={industries:[],cities:[]}, busy=false, toastTimer;
const money=n=>n===null||n===undefined||n===''||!Number.isFinite(Number(n))?'—':Number(n).toLocaleString('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2});
const arr=x=>Array.isArray(x)?x:Array.isArray(x?.items)?x.items:Array.isArray(x?.data)?x.data:[];
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=x=>x&&!isNaN(new Date(x))?new Date(x).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'}):'';
const title=l=>l.service_name||l.subservice_name||l.industry_name||'Professional lead';
const loc=l=>[l.city_name,l.state_name].filter(Boolean).join(', ')||'Location not specified';
const pro=()=>typeof membership?.isPro==='boolean'?membership.isPro:!!(user?.is_pro_member||user?.membership_type==='pro'||membership?.plan_type==='pro');
const pricing=l=>{let r=l.pricing?.shares?.[0], member=typeof l.is_pro_member==='boolean'?l.is_pro_member:pro(), price=Number(r?.[member?'pro':'normal']), shares=Number(r?.shares||l.effective_buyer_capacity);return {shares:Number.isSafeInteger(shares)&&shares>0?shares:0,price:Number.isFinite(price)&&price>0?price:0}};
const available=l=>l.status!=='sold'&&l.status!=='closed'&&l.status!=='invalid'&&l.status!=='quarantined'&&!l.is_purchased&&!l.purchased&&!l.access?.claimed&&!l.access?.purchased&&!/not\s+for\s+sale|test\s+only|test\s+lead\s+capture/i.test([l.customer_name,l.requirement,l.title,l.custom_fields?.['Meta Form']].join(' '));
const leadId=l=>l.lead_id??l.id;
const offline=()=>options?.offlineEnabled===true&&accounts.length>0;
const locked=l=>l.is_exclusive===true&&l.exclusive_can_buy===false;
const preview=l=>String(l.requirement||'').replace(/\b[\w.%+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g,'[email hidden]').replace(/(?:\+?\d[\s().-]*){8,}/g,'[phone hidden]').slice(0,900);
const safeId=v=>/^[1-9]\d{0,9}$/.test(String(v??''));
const amountValid=n=>Number.isFinite(n)&&n>0&&n<=10000000&&Math.abs(n*100-Math.round(n*100))<0.0001;
const pendingKeys=new Map();
function key(){return crypto.randomUUID?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('')}
function toast(msg){$('toast').textContent=msg;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4500)}
function errorBox(e){return '<div class="error" role="alert">'+esc(e?.message||'Something went wrong. Please retry.')+'</div>'}
function localGet(k){try{return JSON.parse(localStorage.getItem(k)||'null')}catch{return null}}
function localSet(k,v){try{if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(v));return true}catch{return false}}
function pendingStorageKey(){return 'pp-prof-payment-v1-'+String(user?.id||'')}
function pending(){return user?localGet(pendingStorageKey()):null}
function setPending(v){if(!user||!localSet(pendingStorageKey(),v))throw new Error('Unable to safely save payment state. Free device storage and try again.')}
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),x=>x.toString(16).padStart(2,'0')).join('');
function resetSession(msg=''){epoch++;user=null;balance=null;membership=null;options=null;accounts=[];pendingKeys.clear();closeModal(true);showLogin(msg)}
async function api(path,method='GET',body=null,idem=false){
 const headers={Accept:'application/json'}, payload=body===null?undefined:JSON.stringify(body), fp=method+' '+path+' '+payload, accountId=user?.id;
 if(body!==null)headers['Content-Type']='application/json';
 let persistentKey=null;
 if(idem&&user&&crypto.subtle&&typeof idem!=='string')persistentKey='pp-prof-mutation-v1-'+user.id+'-'+await digest(fp);
 if(idem){const k=typeof idem==='string'?idem:(persistentKey&&localGet(persistentKey))||pendingKeys.get(fp)||key();pendingKeys.set(fp,k);if(persistentKey)localSet(persistentKey,k);headers['Idempotency-Key']=k;}
 const ctl=new AbortController(), timer=setTimeout(()=>ctl.abort(),path.includes('/reference')||path==='/wallet/topups'?60000:30000);
 let response,d;
 try{response=await fetch('/api'+path,{method,headers,body:payload,credentials:'include',cache:'no-store',redirect:'error',signal:ctl.signal});
 if(response.status===204)d={};else{const raw=await response.text();try{d=raw?JSON.parse(raw):{}}catch{throw Object.assign(new Error('Unexpected server response. Check payment status before retrying.'),{status:response.status})}}}
 catch(e){if(e.status)throw e;throw Object.assign(new Error(e.name==='AbortError'?'Connection timed out. Check the transaction status before retrying.':'Unable to connect to ProPulse. Check your internet connection.'),{network:true});}
 finally{clearTimeout(timer)}
 if(response.status===401&&!['/auth/login','/auth/session','/auth/google','/auth/signup','/auth/forgot-password','/auth/reset-password'].includes(path)&&String(user?.id)===String(accountId)){resetSession('Your session expired. Please sign in again.');}
 if(!response.ok){if(idem&&response.status<500&&![401,429].includes(response.status)&&d.code!=='IDEMPOTENCY_IN_PROGRESS'){pendingKeys.delete(fp);if(persistentKey)localSet(persistentKey,null)}let e=new Error(d.error||d.message||'Request failed ('+response.status+').');e.code=d.code;e.status=response.status;e.paymentId=d.paymentId??d.payment_id;throw e}
 if(d?.degraded||d?.unavailable){throw Object.assign(new Error(d.message||'ProPulse is temporarily unavailable. Please retry.'),{network:true})}
 if(idem){pendingKeys.delete(fp);if(persistentKey)localSet(persistentKey,null)}
 return d;
}
function closeModal(force=false){if(busy&&!force)return false;modal.hidden=true;mc.replaceChildren();return true}
function showModal(html){mc.innerHTML=html;modal.hidden=false;mc.querySelector('[data-close]')?.addEventListener('click',()=>closeModal())}
function modalTitle(label){return '<div class="row"><h2>'+esc(label)+'</h2><button class="close" data-close aria-label="Close">×</button></div>'}
function showLogin(msg=''){
 authStart('login');nativeBridge()?.clearSession();epoch++;user=null;nav.hidden=true;$('balance').hidden=true;modal.hidden=true;
 main.innerHTML='<section class="card login"><span class="tag">PROFESSIONAL ACCESS</span><h1>Welcome back.</h1><p class="sub">Sign in to your ProPulse business account to find and purchase leads.</p><form id="login"><label class="label" for="email">Email address</label><input id="email" name="email" type="email" autocomplete="username" placeholder="you@company.com" required><label class="label" for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required><label class="checkbox"><input type="checkbox" id="remember" checked>Keep me signed in</label><div id="loginError">'+(msg?errorBox(new Error(msg)):'')+'</div><button class="primary accent" type="submit">Sign in</button></form><div class="row wrap"><button class="link" type="button" id="forgotPassword">Forgot password?</button><button class="link" type="button" id="createAccount">Create account</button></div><div class="rule"></div><button class="secondary google-signin" type="button" id="googleLogin"><span class="google-g">G</span> Continue with Google</button></section><p class="muted" style="text-align:center;font-size:12px">Secure connection to ProPulse Business</p>';
 $('forgotPassword').onclick=showForgot;$('createAccount').onclick=()=>showSignup();$('googleLogin').onclick=startGoogle;
 $('login').onsubmit=async ev=>{ev.preventDefault();let b=ev.target.querySelector('button');b.disabled=true;b.textContent='Signing in…';$('loginError').innerHTML='';
 try{const d=await api('/auth/login','POST',{email:$('email').value.trim(),password:$('password').value,remember:$('remember').checked}); $('password').value='';await acceptUser(d.user)}
 catch(e){$('loginError')&&($('loginError').innerHTML=errorBox(e))}
 finally{b.disabled=false;b.textContent='Sign in'}};
}
async function acceptUser(u){
 if(!u||!safeId(u.id)){showLogin('Please verify your account and sign in again.');return}
 if(u.role!=='business'){try{await api('/auth/logout','POST')}catch{}showLogin('This app is for professional / business accounts only.');return}
 if(accountProofNeeded(u)||localGet(proofEmailKey(u.email))){localSet(companyProofKey(u.id),true);showProofCompletion(u);return}authScreen='signedin';authGeneration++;user=u;nativeBridge()?.setSession(String(u.id));balance=null;options=null;membership=null;accounts=[];nav.hidden=false;$('balance').hidden=false;updateBalance();page=1;filters={search:'',industryId:'',cityId:''};switchTab('leads');
}
function updateBalance(){$('balance').textContent='Wallet '+money(balance)}
async function refreshAccount(){let ident=user?.id;let result=await Promise.allSettled([api('/wallet?summary=1'),api('/payments/membership/current'),api('/payment-receiving-details/options'),api('/payment-receiving-details')]);if(!user||user.id!==ident)return;
 balance=result[0].status==='fulfilled'?result[0].value.balance??result[0].value.wallet?.balance??null:null;updateBalance();
 membership=result[1].status==='fulfilled'?result[1].value:null;
 options=result[2].status==='fulfilled'?result[2].value:null;
 accounts=result[3].status==='fulfilled'?arr(result[3].value).filter(x=>x.is_active!==false&&(x.upi_id||x.account_number)):[];accountLoadError=result[2].status!=='fulfilled'||result[3].status!=='fulfilled';}
function still(id){return user&&epoch===id}
function renderError(e,id){if(!still(id))return;main.innerHTML=errorBox(e)+'<button id="retry" class="primary">Try again</button>';$('retry').onclick=()=>switchTab(tab)}
function heading(h,s){return '<h1>'+esc(h)+'</h1><p class="sub">'+esc(s)+'</p>'}
function empty(h,s){return '<section class="card empty"><h2>'+esc(h)+'</h2><p>'+esc(s)+'</p></section>'}
function opts(list,selected,name){return '<option value="">All '+esc(name)+'</option>'+list.map(x=>'<option value="'+esc(x.id)+'" '+(String(x.id)===String(selected)?'selected':'')+'>'+esc(x.name||x.city_name||x.industry_name||'')+'</option>').join('')}
function pendingBanner(){let p=pending();if(!p)return '';return '<section class="card note"><b>Unresolved payment</b><p>Review the existing payment before starting another purchase. Never pay twice.</p><button class="secondary" id="resume">Review payment</button></section>'}
function bindPending(){$('resume')?.addEventListener('click',()=>reviewPending())}
function switchTab(t){if(!user||busy)return;closeModal();tab=t;epoch++;const id=epoch;document.querySelectorAll('[data-tab]').forEach(b=>{b.classList.toggle('active',b.dataset.tab===t);b.setAttribute('aria-current',b.dataset.tab===t?'page':'false')});main.innerHTML='<div class="loading">Loading…</div>';window.scrollTo(0,0);({leads:showLeads,mine:showMine,wallet:showWallet,notifications:showNotifications,profile:showProfile}[t]||showLeads)(id).catch(e=>renderError(e,id))}
async function showLeads(id){
 const session=await api('/auth/session');if(!still(id))return;if(!session.authenticated||String(session.user?.id)!==String(user.id)||session.user?.role!=='business'){resetSession('Please sign in again.');return}user=session.user;
 const params=new URLSearchParams({status:'available',page:String(page),limit:'20'});Object.entries(filters).forEach(([k,v])=>{if(v)params.set(k,v)});
 const [d]=await Promise.all([api('/leads?'+params),refreshAccount(),Promise.allSettled([api('/industries'),api('/cities')]).then(r=>{if(r[0].status==='fulfilled')refs.industries=arr(r[0].value);if(r[1].status==='fulfilled')refs.cities=arr(r[1].value)})]);if(!still(id))return;
 const items=arr(d).filter(available);
 main.innerHTML=heading('Find leads','Browse customer enquiries matching your account.')+alertBanner()+pendingBanner()+'<form class="card" id="filter"><input name="search" type="search" placeholder="Search leads" value="'+esc(filters.search)+'" aria-label="Search leads"><div class="filters"><select name="industryId" aria-label="Industry">'+opts(refs.industries,filters.industryId,'industries')+'</select><select name="cityId" aria-label="City">'+opts(refs.cities,filters.cityId,'cities')+'</select></div><div class="row"><button class="primary smallbtn grow" type="submit">Search</button><button class="link" type="button" id="resetFilters">Reset</button></div></form>'+
 (items.length?items.map((l,i)=>{const p=pricing(l);return '<article class="card"><span class="tag">'+esc(l.industry_name||'Lead')+'</span><div class="row"><h2 class="grow">'+esc(title(l))+'</h2><div class="price">'+(p.price>0?money(p.price):'—')+'</div></div><div class="meta"><span>'+esc(loc(l))+'</span><span>'+esc(date(l.created_at))+'</span></div><div class="meta">'+(l.budget?'<span>Budget: '+esc(money(l.budget))+'</span>':'')+(l.property_type?'<span>'+esc(l.property_type)+'</span>':'')+(l.buyer_slots_remaining!=null?'<span>'+esc(l.buyer_slots_remaining)+' slot(s) left</span>':'')+'</div><div class="rule"></div><div class="row"><small>Contact details unlocked after purchase</small><button class="secondary smallbtn" data-buy="'+i+'" '+(p.price>0&&p.shares>0&&!locked(l)?'':'disabled')+'>'+(locked(l)?'Pro early access':'View & buy')+'</button></div></article>'}).join(''):empty('No available leads','Leads match your registered services and locations. Try changing filters, or update your profile on the website.'))+
 '<div class="row"><button class="secondary" id="prev" '+(page===1?'disabled':'')+'>Previous</button><small>Page '+page+'</small><button class="secondary" id="next" '+(d.pagination?.hasNext?'':'disabled')+'>Next</button></div>';
 $('filter').onsubmit=e=>{e.preventDefault();let f=new FormData(e.target);filters={search:String(f.get('search')||'').trim(),industryId:String(f.get('industryId')||''),cityId:String(f.get('cityId')||'')};page=1;switchTab('leads')};$('resetFilters').onclick=()=>{filters={search:'',industryId:'',cityId:''};page=1;switchTab('leads')};$('prev').onclick=()=>{if(page>1){page--;switchTab('leads')}};$('next').onclick=()=>{page++;switchTab('leads')};main.querySelectorAll('[data-buy]').forEach(b=>b.onclick=()=>buy(items[Number(b.dataset.buy)]));bindPending();bindAlerts()
}
function paymentChoices(){return '<p class="note">UPI / bank transfer · Admin verification required</p>'}
const validUpi=v=>/^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{1,63}$/.test(String(v||''));
function upiLink(a,amount){return validUpi(a.upi_id)&&amountValid(amount)?'upi://pay?'+new URLSearchParams({pa:a.upi_id,pn:String(a.account_name||a.label||'ProPulse').slice(0,100),am:amount.toFixed(2),cu:'INR'}).toString():''}
function paymentAccounts(amount,draft){
 const already=draft?.phase==='submitting'||draft?.transferOpened===true;
 return '<div class="note">'+(already?'If you already transferred money, do not pay again. Submit the original receipt and UTR below.':'Transfer exactly <b>'+money(amount)+'</b> to one of the receiving accounts supplied by ProPulse. Verify the recipient in your UPI or banking app.')+' Contact details or wallet credit unlock only after admin approval.</div>'+accounts.map((a,i)=>{
 const rows=[['Account',a.account_name],['UPI ID',a.upi_id],['Bank',a.bank_name],['Account number',a.account_number],['IFSC',a.ifsc_code],['Branch',a.branch_name]].filter(x=>x[1]);let qr=String(a.qr_code||'');const qrSafe=/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(qr)&&qr.length<3000000;
 const link=upiLink(a,amount);
 return '<section class="card transferAccount"><h3>'+esc(a.label||'Payment account')+'</h3>'+rows.map(x=>'<div class="kv"><span>'+esc(x[0])+'</span><span class="selectable">'+esc(x[1])+'</span>'+(['UPI ID','Account number','IFSC'].includes(x[0])?'<button type="button" class="link copy-field" data-copy="'+esc(x[1])+'">Copy</button>':'')+'</div>').join('')+(qrSafe?'<img class="paymentQr" alt="ProPulse receiving QR code" src="'+esc(qr)+'">':'')+(a.instructions?'<p class="detail">'+esc(a.instructions)+'</p>':'')+(link&&!already?'<a class="primary accent upi-launch" data-upi="true" href="'+esc(link)+'">Open UPI app</a>':'')+'</section>'
}).join('')+(already?'<div class="note">If your previous attempt was cancelled and no money was transferred, you can use the bank details above. Do not pay twice.</div>':'')
}
function wireTransfer(){
 mc.querySelectorAll('[data-copy]').forEach(b=>b.onclick=async()=>{const value=b.dataset.copy;try{if(!navigator.clipboard?.writeText)throw Error();await navigator.clipboard.writeText(value);toast('Copied payment detail.')}catch{const t=document.createElement('textarea');t.value=value;t.style.position='fixed';t.style.opacity='0';mc.append(t);t.select();let ok=false;try{ok=document.execCommand('copy')}catch{}t.remove();toast(ok?'Copied payment detail.':'Long-press the payment detail to copy it.')}});
 mc.querySelectorAll('[data-upi]').forEach(a=>a.addEventListener('click',e=>{try{const p=pending();if(!p)throw Error();recordPayment(p,{transferOpened:true});mc.querySelectorAll('[data-upi]').forEach(x=>{if(x!==a)x.remove()});setTimeout(()=>{if(a.isConnected){a.remove();toast('After transfer, return here and submit your original receipt.')}},100)}catch{e.preventDefault();toast('Unable to save this payment. Do not initiate a transfer.')}}))
}
function proofFields(){return '<label class="label" for="utr">Payment reference / UTR</label><input id="utr" name="utr" maxlength="100" autocomplete="off" required placeholder="Enter the actual transfer reference"><label class="label" for="proof">Payment receipt</label><input type="file" id="proof" accept="image/png,image/jpeg,image/webp,application/pdf" required><small>PNG, JPG, WebP or PDF · Maximum 5 MB</small><label class="checkbox"><input id="paidConfirm" type="checkbox" required>I have already made this transfer and checked the amount.</label>'}
async function readProof(file){
 if(!file||!file.size||file.size>5*1024*1024)throw new Error('Select a valid payment proof no larger than 5 MB.');
 const type=file.type.toLowerCase();if(!['image/png','image/jpeg','image/webp','application/pdf'].includes(type))throw new Error('Use PNG, JPG, WebP or PDF proof.');
 const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer());
 const good=type==='image/png'?[137,80,78,71,13,10,26,10].every((x,i)=>bytes[i]===x):type==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:type==='application/pdf'?String.fromCharCode(...bytes.slice(0,5))==='%PDF-':String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP';
 if(!good)throw new Error('The selected file content does not match its type.');
 return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error('Unable to read payment proof.'));reader.readAsDataURL(file)})
}
function definitive(e){return e.status>=400&&e.status<500&&![401,408,409,429].includes(e.status)&&!e.paymentId}
function newJournal(p){if(pending())throw new Error('Resolve your existing payment first.');const record={...p,version:2,createdAt:Date.now(),requestKey:key(),phase:'creating'};setPending(record);return record}
function recordPayment(p,extra){const n={...p,...extra};setPending(n);return n}
function resultPaymentId(d){return d.payment_id??d.paymentId??d.payment?.id}
function resultExternal(d){return Number(d.external_amount??d.externalAmount??d.payment?.external_amount??0)}
function isPaidResult(d){return d?.status==='paid'||d?.payment?.status==='paid'||d?.alreadyPurchased===true||d?.alreadyFinalized===true}
async function completeFromServer(p){
 const state=await reconcile(p);
 if(state==='paid'){setPending(null);toast(p.kind==='lead'?'Purchase verified. Open My leads.':'Wallet payment verified.');return p.kind==='lead'?'mine':'wallet'}
 if(state==='submitted'){setPending(null);toast('Payment proof received. Awaiting ProPulse approval.');return 'wallet'}
 if(state==='terminal'){setPending(null);toast('Payment ended without approval. Check wallet history.');return 'wallet'}
 throw new Error('Payment is awaiting server verification. Review payment status before trying again.');
}
function buy(l){
 if(pending())return reviewPending();if(!safeId(l.id)||!available(l)||locked(l))return toast('This lead cannot be purchased.');
 const p=pricing(l);if(!p.price||!p.shares)return toast('Pricing unavailable.');
 showModal(modalTitle('Purchase lead')+'<span class="tag">'+esc(l.industry_name||'Lead')+'</span><h2>'+esc(title(l))+'</h2><p class="muted">'+esc(loc(l))+'</p>'+(l.property_type?'<p>Property: '+esc(l.property_type)+'</p>':'')+(l.budget?'<p>Budget: '+esc(money(l.budget))+'</p>':'')+(preview(l)?'<h3>Requirement</h3><p class="detail">'+esc(preview(l))+'</p>':'')+'<div class="rule"></div><div class="kv"><span>Lead price</span><span>'+money(p.price)+'</span></div><div class="kv"><span>Wallet balance</span><span>'+money(balance)+'</span></div><label class="checkbox"><input type="checkbox" id="useWallet" '+(balance>0?'checked':'disabled')+'>Use available wallet balance</label><div id="split"></div><div id="methodArea">'+paymentChoices()+'</div><p class="note">The server checks price, capacity and eligibility. Customer contact details unlock only after the server confirms payment.</p><div id="paymentError"></div><button class="primary accent" id="confirm">Confirm purchase</button>');
 function split(){let w=$('useWallet').checked?Math.min(Number(balance)||0,p.price):0;let rest=Math.max(0,p.price-w);$('split').innerHTML='<div class="kv"><span>From wallet</span><span>'+money(w)+'</span></div><div class="kv"><span>Additional payment</span><span>'+money(rest)+'</span></div>'+(!offline()&&rest>0?'<p class="error">No external payment method is currently available.</p>':'');$('methodArea').hidden=rest===0||!offline();$('confirm').disabled=rest>0&&!offline()}
 $('useWallet').onchange=split;split();
 $('confirm').onclick=()=>paymentAction('confirm',async()=>{
  const useWallet=$('useWallet').checked;const method='manual';await refreshAccount();if(!user)throw new Error('Sign in again.');const rest=Math.max(0,p.price-(useWallet?Math.min(Number(balance)||0,p.price):0));if(rest>0&&!offline())throw new Error('Manual payment is unavailable. Refresh the wallet before purchasing.');const fresh=await api('/leads/'+l.id);const fp=pricing(fresh);if(!available(fresh)||locked(fresh)||fp.price!==p.price||fp.shares!==p.shares){toast('Lead pricing or availability changed. Review the current lead.');return 'leads'}let rec=newJournal({kind:'lead',leadId:Number(l.id),shares:p.shares,useWallet,channel:method,quotedAmount:p.price});
  let d;try{d=await api('/leads/'+l.id+'/purchase','POST',{shares:p.shares,useWallet},rec.requestKey)}catch(e){if(e.paymentId&&safeId(e.paymentId))rec=recordPayment(rec,{paymentId:e.paymentId,phase:'prepared'});else if(definitive(e)||['NOT_AVAILABLE','CAPACITY_REACHED','ALREADY_PURCHASED','PRO_REQUIRED','PROFILE_MISMATCH'].includes(e.code))setPending(null);throw e}
  const external=resultExternal(d), needs=Boolean(d.requires_external_payment??d.requiresExternalPayment??(d.payment?.status==='pending'&&external>0));
  if(needs){let paymentId=resultPaymentId(d);if(!safeId(paymentId)||!amountValid(external))throw new Error('The server returned an incomplete payment reference. Review your transactions before paying.');
   rec=recordPayment(rec,{phase:'prepared',paymentId:Number(paymentId),externalAmount:external,channel:'manual'});
   // Require a fresh, explicit confirmation of the actual server-calculated amount.
   return ()=>reviewPending();
  }
  if(isPaidResult(d)||d.status==='paid'){return await completeFromServer(rec)}
  return await completeFromServer(rec)
 })
}
async function paymentAction(btn,fn){
 if(busy||!user)return;busy=true;let b=$(btn);if(b){b.disabled=true;b.textContent='Processing…'}if($('paymentError'))$('paymentError').innerHTML='';
 let dest=null;try{dest=await fn()}catch(e){if($('paymentError'))$('paymentError').innerHTML=errorBox(e);if(pending()&&pending().phase!=='transfer'&&b&&b.isConnected){b.textContent='Review existing payment';b.type='button';b.onclick=()=>reviewPending()}else if(b&&b.isConnected)b.textContent='Retry'}
 finally{busy=false;if(b?.isConnected)b.disabled=false;if(dest&&user){closeModal();if(typeof dest==='function')dest();else switchTab(dest)}}
}
async function reconcile(p){
 if(p.kind==='lead'){const purchased=arr(await api('/leads/purchased'));if(purchased.some(l=>String(leadId(l))===String(p.leadId)))return 'paid'}
 if(p.channel==='manual'&&p.kind==='wallet'&&p.referenceHash){const rows=arr(await api('/wallet/topups/history'));for(const x of rows){if(x.reference&&await digest(String(x.reference).trim().toLowerCase())===p.referenceHash){const status=String(x.status).toLowerCase();return ['approved','paid','completed'].includes(status)?'paid':['rejected','failed'].includes(status)?'terminal':'submitted'}}}
 // Direct payment rows identify exact payment IDs; the summary endpoint only returns counts.
 let rows=[];for(let pageNo=1;pageNo<=5;pageNo++){const h=await api('/wallet/history?page='+pageNo+'&limit=100');rows.push(...arr(h.combined));if(!h.has_more)break}
 let found=p.paymentId?rows.find(x=>x.source==='direct'&&String(x.payment_id)===String(p.paymentId)):null;
 if(!found&&p.kind==='lead'&&p.leadId){const matching=rows.filter(x=>x.source==='direct'&&x.purchase_type==='lead'&&String(x.purchase_id)===String(p.leadId)&&String(x.status)==='pending');if(matching.length===1)found=matching[0]}
 if(!found&&p.kind==='wallet'&&p.channel==='online'&&!p.paymentId){const matching=rows.filter(x=>x.source==='direct'&&x.purchase_type==='wallet_topup'&&Number(x.amount)===Number(p.quotedAmount)&&new Date(x.created_at).getTime()>=Number(p.createdAt)-15000);if(matching.length===1)found=matching[0]}
 if(found){if(!p.paymentId&&safeId(found.payment_id)){Object.assign(p,{paymentId:Number(found.payment_id),externalAmount:Number(found.external_amount||found.amount),phase:'prepared'});setPending(p)}
  const status=String(found.status).toLowerCase();if(['failed','rejected','cancelled','refunded'].includes(status))return 'terminal';
  if(status==='paid')return p.kind==='lead'?'pending':'paid';
  if(found.manual_reference)return 'submitted';
  if(found.payment_method==='gateway'&&p.channel!=='online'){p.channel='online';setPending(p)}
 }
 return 'pending'
}
async function reviewPending(){
 if(busy||!user)return;let p=pending();if(!p)return switchTab(tab);
 if(p.kind==='wallet'&&p.channel==='manual'&&p.phase==='transfer'){await refreshAccount();if(!user)return;if(offline()){manualTopup(p);return}}
 showModal(modalTitle('Review payment')+'<p>Checking the server for your payment status…</p><div id="paymentError"></div>');busy=true;let checked=false,checkError=null;
 try{const state=await reconcile(p);checked=true;if(!user)return;if(['paid','submitted','terminal'].includes(state)){setPending(null);toast(state==='paid'?'Payment verified.':state==='submitted'?'Payment proof received; awaiting approval.':'Payment ended without approval.');busy=false;closeModal();switchTab(p.kind==='lead'&&state==='paid'?'mine':'wallet');return}}
 catch(e){checkError=e}
 finally{busy=false}
 if(!user)return;p=pending();if(!p)return switchTab(tab);
 const hasId=safeId(p.paymentId),amt=Number(p.externalAmount??p.quotedAmount);const canAbandon=checked&&!hasId&&p.kind==='wallet'&&p.channel==='online'&&Date.now()-Number(p.createdAt)>30*60*1000;const canRetryManual=checked&&!hasId&&p.kind==='wallet'&&p.channel==='manual'&&p.phase==='submitting'&&offline();
 showModal(modalTitle('Review payment')+'<p>Do not start another payment until this transaction is resolved.</p>'+(hasId?'<div class="kv"><span>Reference</span><span>'+esc(p.paymentId)+'</span></div>':'<div class="note">The server has not returned a payment reference. Check wallet history or contact ProPulse support before retrying.</div>')+(amountValid(amt)?'<div class="kv"><span>Amount</span><span>'+money(amt)+'</span></div>':'')+(checked&&hasId&&p.channel==='manual'&&offline()?'<button id="manualPay" class="primary accent">Submit transfer proof</button>':'')+(p.channel==='online'?'<p class="note">This earlier online payment must be reviewed on the website. This app accepts manual transfers only.</p>':'')+(canRetryManual?'<button id="retryManual" class="secondary">Resubmit original receipt (do not pay again)</button>':'')+(checked&&!hasId&&p.kind==='lead'&&p.phase==='creating'?'<button id="retryLead" class="secondary">Recover existing lead reservation</button>':'')+(canAbandon?'<label class="checkbox"><input id="clearConfirm" type="checkbox">I checked the website and bank records and did not make this payment.</label><button id="clearUnknown" class="secondary">Clear unresolved local reference</button>':'')+'<div id="paymentError">'+(checkError?errorBox(checkError):'')+'</div><button id="checkPay" class="primary">Refresh payment status</button><a class="link" href="https://propulsetechnologies.online/wallet">Review on ProPulse website</a>');
 $('checkPay').onclick=()=>reviewPending();$('clearUnknown')?.addEventListener('click',()=>{if(!$('clearConfirm').checked)return toast('Confirm that no payment was made.');setPending(null);closeModal();switchTab('wallet')});
 $('manualPay')?.addEventListener('click',()=>manualProof(p));
 $('retryManual')?.addEventListener('click',()=>manualTopup(p));
 $('retryLead')?.addEventListener('click',()=>paymentAction('retryLead',async()=>{if(!safeId(p.leadId)||!p.requestKey)throw new Error('Invalid pending reference.');if(Date.now()-p.createdAt>23*60*60*1000)throw new Error('This reservation is too old to recover safely; use the website or support.');
 const d=await api('/leads/'+p.leadId+'/purchase','POST',{shares:p.shares,useWallet:p.useWallet},p.requestKey);const payId=resultPaymentId(d);
 if(safeId(payId)&&resultExternal(d)>0){recordPayment(p,{paymentId:Number(payId),externalAmount:resultExternal(d),phase:'prepared'});return ()=>reviewPending()}return completeFromServer(p)}));
}
function manualProof(p){
 if(!offline()||!safeId(p.paymentId)||!amountValid(Number(p.externalAmount)))return toast('Manual payment unavailable. Review your payment on the website.');
 showModal(modalTitle('Submit payment proof')+paymentAccounts(Number(p.externalAmount),p)+'<form id="manualForm">'+proofFields()+'<div id="paymentError"></div><button class="primary accent" id="manualSubmit" type="submit">Submit for verification</button></form>');
 wireTransfer();$('manualForm').onsubmit=e=>{e.preventDefault();if(busy)return;const ref=$('utr').value.trim(),file=$('proof').files[0];if(!ref||!$('paidConfirm').checked)return;
 paymentAction('manualSubmit',async()=>{const proofUrl=await readProof(file);const referenceHash=await digest(ref.toLowerCase());if(p.referenceHash&&p.referenceHash!==referenceHash)throw new Error('Use the original transfer reference.');recordPayment(p,{phase:'submitting',referenceHash});const d=await api('/payments/'+p.paymentId+'/reference','POST',{manualReference:ref,proofUrl,notes:'ProPulse Professionals app payment'});if(d.status!=='pending'&&d.status!=='paid')throw new Error('Unconfirmed payment acknowledgement. Review the existing payment.');setPending(null);toast(d.status==='paid'?'Payment verified.':'Proof submitted for manual verification.');return d.status==='paid'?'mine':'wallet'})
 };
}
async function showMine(id){let d=await api('/leads/purchased');if(!still(id))return;let items=arr(d);main.innerHTML=heading('My leads','Customer contacts and follow-ups for purchased leads.')+pendingBanner()+(items.length?items.map((l,i)=>'<article class="card"><span class="tag">'+esc((l.crm_status||'new').replace(/_/g,' '))+'</span><h2>'+esc(l.customer_name||title(l))+'</h2><div class="meta"><span>'+esc(title(l))+'</span><span>'+esc(loc(l))+'</span></div><button class="secondary" data-detail="'+i+'">View contact & follow-up</button></article>').join(''):empty('No purchased leads yet','Purchased customer details will appear here.'));main.querySelectorAll('[data-detail]').forEach(b=>b.onclick=()=>leadDetail(items[Number(b.dataset.detail)]));bindPending()}
const statuses=['new','contacted','follow_up','interested','meeting','won','lost','not_interested'];
function leadDetail(l){let phone=String(l.customer_phone||'').replace(/[^+\d]/g,''), email=String(l.customer_email||'');showModal(modalTitle(l.customer_name||title(l))+'<p class="muted">'+esc(title(l)+' · '+loc(l))+'</p>'+(phone?'<a class="contact" href="tel:'+esc(phone)+'">Call '+esc(l.customer_phone)+'</a>':'')+(email?'<a class="contact" href="mailto:'+esc(encodeURIComponent(email))+'">'+esc(email)+'</a>':'')+(l.budget?'<div class="kv"><span>Budget</span><span>'+esc(money(l.budget))+'</span></div>':'')+(l.requirement?'<div class="rule"></div><h3>Requirement</h3><p class="detail">'+esc(l.requirement)+'</p>':'')+'<div class="rule"></div><form id="crm"><label class="label">Status</label><select name="status">'+statuses.map(s=>'<option '+(s===(l.crm_status||'new')?'selected':'')+' value="'+s+'">'+esc(s.replace(/_/g,' '))+'</option>').join('')+'</select><label class="label">Follow-up date</label><input name="followUp" type="date" value="'+esc(l.next_followup_at?String(l.next_followup_at).slice(0,10):'')+'"><label class="label">Notes</label><textarea name="remarks" maxlength="2000">'+esc(l.crm_remarks||'')+'</textarea><div id="crmError"></div><button class="primary" type="submit">Save follow-up</button></form>');
 $('crm').onsubmit=async e=>{e.preventDefault();let b=e.target.querySelector('button'),f=new FormData(e.target);b.disabled=true;try{await api('/leads/'+encodeURIComponent(leadId(l))+'/crm','PATCH',{status:f.get('status'),remarks:f.get('remarks'),nextFollowupAt:f.get('followUp')?f.get('followUp')+'T09:00:00':null,markFollowedUp:false});toast('Follow-up saved.');closeModal();switchTab('mine')}catch(e){$('crmError')&&($('crmError').innerHTML=errorBox(e))}finally{b.disabled=false}}
}
async function showWallet(id){
 const [d,topups]=await Promise.all([api('/wallet/history?page=1&limit=50'),api('/wallet/topups/history'),refreshAccount()]);if(!still(id))return;
 let tx=arr(d.combined||d),tops=arr(topups),pendingRows=tx.filter(x=>x.source==='direct'&&x.status==='pending'&&!x.manual_reference&&['lead','wallet_topup'].includes(x.purchase_type)&&safeId(x.payment_id));
 main.innerHTML=heading('Wallet','Pay for leads and track transactions.')+pendingBanner()+'<section class="card hero"><small>AVAILABLE BALANCE</small><div class="big">'+money(balance)+'</div><button id="topup" class="secondary">+ Add balance</button></section>'+'<p class="note">Recharge by UPI or bank transfer. Your balance updates after administrator verification.</p>'+
 (pendingRows.length?'<h2>Unfinished payments</h2>'+pendingRows.map((x,i)=>'<article class="card"><div class="row"><div><h3>'+esc(x.purchase_type==='lead'?'Lead purchase':'Wallet top-up')+'</h3><small>Payment #'+esc(x.payment_id)+'</small></div><strong>'+money(x.external_amount||x.amount)+'</strong></div><button data-resume-history="'+i+'" class="secondary">Review payment</button></article>').join(''):'')+
 (tops.length?'<h2>Wallet recharge requests</h2>'+tops.map(x=>'<article class="card"><div class="row"><div><h3>Wallet recharge</h3><small>'+esc([date(x.created_at),x.status].filter(Boolean).join(' · '))+'</small></div><strong>'+money(x.amount)+'</strong></div></article>').join(''):'')+
 '<h2>Recent transactions</h2>'+(tx.length?tx.map(x=>'<article class="card"><div class="row"><div class="grow"><h3>'+esc(x.description||x.title||String(x.type||x.kind||'Transaction').replace(/_/g,' '))+'</h3><small>'+esc([date(x.created_at),x.status].filter(Boolean).join(' · '))+'</small></div><strong>'+esc(money(x.amount))+'</strong></div></article>').join(''):empty('No transactions','Your wallet activity will appear here.'));
 $('topup').onclick=()=>topup();bindPending();main.querySelectorAll('[data-resume-history]').forEach(b=>b.onclick=()=>{if(pending())return reviewPending();const x=pendingRows[Number(b.dataset.resumeHistory)],kind=x.purchase_type==='lead'?'lead':'wallet',channel=x.payment_method==='gateway'||kind==='wallet'?'online':'manual';newJournal({kind,channel,leadId:kind==='lead'?Number(x.purchase_id):null,paymentId:Number(x.payment_id),externalAmount:Number(x.external_amount||x.amount)});recordPayment(pending(),{phase:'prepared'});reviewPending()});
}
async function topup(){
 if(busy||!user)return;if(pending())return reviewPending();
 showModal(modalTitle('Add wallet balance')+'<p>Refreshing payment methods…</p>');busy=true;try{await refreshAccount()}finally{busy=false};if(!user)return;
 if(!offline()){showModal(modalTitle('Add wallet balance')+'<p class="note">'+(accountLoadError?'Payment settings could not be loaded. Retry the connection before paying.':'No manual payment method is available right now. Please check with ProPulse support.')+'</p><button id="retryMethods" class="primary">Refresh payment methods</button><a class="link" href="https://propulsetechnologies.online/wallet">Open website</a>');$('retryMethods').onclick=()=>topup();return}
 showModal(modalTitle('Add wallet balance')+'<form id="topupForm"><label class="label" for="amount">Amount in ₹</label><input type="number" id="amount" min="1" max="10000000" step="0.01" placeholder="Enter amount" inputmode="decimal" required>'+paymentChoices()+'<div id="paymentError"></div><button id="topupPay" class="primary accent" type="submit">Continue</button></form>');
 $('topupForm').onsubmit=e=>{e.preventDefault();const amount=Number($('amount').value);if(!amountValid(amount)||amount<1)return toast('Enter a valid amount of ₹1 or more.');if(pending())return reviewPending();try{const p=newJournal({kind:'wallet',channel:'manual',quotedAmount:amount});manualTopup(recordPayment(p,{phase:'transfer'}))}catch(e){$('paymentError').innerHTML=errorBox(e)}};
}
function manualTopup(draft){
 const amount=Number(draft.quotedAmount);
 if(!offline()||!amountValid(amount))return toast('Manual payment is unavailable. Review your payment on the website.');
 showModal(modalTitle('Recharge by transfer')+paymentAccounts(amount,draft)+'<form id="offlineTopup">'+proofFields()+'<div id="paymentError"></div><button id="manualTopupPay" class="primary accent" type="submit">Submit recharge request</button></form>'+(draft.phase==='transfer'?'<div class="rule"></div><button id="cancelDraft" class="secondary">Cancel unpaid recharge draft</button><small>Only cancel if you have not transferred money.</small>':''));
 wireTransfer();
 $('cancelDraft')?.addEventListener('click',()=>{if(busy)return;showModal(modalTitle('Cancel recharge draft?')+'<p>Cancel only if you checked your UPI or bank account and did not transfer money.</p><label class="checkbox"><input id="cancelUnpaid" type="checkbox">I confirm no money was transferred.</label><button id="confirmCancelDraft" class="primary">Cancel unpaid draft</button><button id="keepDraft" class="secondary">Keep draft</button>');$('confirmCancelDraft').onclick=()=>{if(!$('cancelUnpaid').checked)return toast('Confirm that no money was transferred.');try{setPending(null);closeModal();switchTab('wallet')}catch(e){toast(e.message)}};$('keepDraft').onclick=()=>manualTopup(pending())});
 $('offlineTopup').onsubmit=e=>{e.preventDefault();if(busy)return;const ref=$('utr').value.trim(),file=$('proof').files[0];if(!ref||!$('paidConfirm').checked)return;
 paymentAction('manualTopupPay',async()=>{const proof=await readProof(file),referenceHash=await digest(ref.toLowerCase()),proofHash=await digest(proof);let p=pending();if(!p||p.kind!=='wallet'||p.channel!=='manual'||Number(p.quotedAmount)!==amount)throw new Error('Recharge draft changed. Review the existing transfer.');
 if(p.referenceHash&&p.referenceHash!==referenceHash)throw new Error('Use the original transfer reference. Do not make another transfer.');
 if(p.proofHash&&p.proofHash!==proofHash)throw new Error('Use the same receipt that was submitted previously. Contact support if unavailable.');
 // Journal the reference before the request. No receipt, UTR, or account data are stored locally.
 p=recordPayment(p,{phase:'submitting',referenceHash,proofHash});
 const d=await api('/wallet/topups','POST',{amount,reference:ref,proof_url:proof},p.requestKey);
 if(!safeId(d.id))throw new Error('No top-up reference returned. Check recharge history.');
 setPending(null);toast('Recharge request submitted. Balance updates after approval.');return 'wallet'
 })}
}
async function showNotifications(id){let d=await api('/notifications?page=1&limit=20');if(!still(id))return;let items=arr(d);main.innerHTML=heading('Notifications','Updates from your ProPulse account.')+alertBanner(true)+(items.length?'<button id="readAll" class="secondary" style="margin-bottom:12px">Mark all read</button>'+items.map((n,i)=>'<article class="card '+(!n.is_read&&!n.read_at?'alert-unread':'')+'"><h3>'+esc(n.title||'Update')+'</h3><p class="detail">'+esc(n.message||n.body||'')+'</p><div class="row"><small>'+esc(date(n.created_at))+'</small>'+(!n.is_read&&!n.read_at?'<button class="link" data-read="'+i+'">Mark read</button>':'')+'</div></article>').join(''):empty('No notifications','You’re all caught up.'));bindAlerts();$('readAll')?.addEventListener('click',async()=>{try{await api('/notifications/read-all','POST');switchTab('notifications')}catch(e){toast(e.message)}});main.querySelectorAll('[data-read]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{await api('/notifications/'+encodeURIComponent(items[Number(b.dataset.read)].id)+'/read','PATCH');switchTab('notifications')}catch(e){toast(e.message);b.disabled=false}})}
async function showProfile(id){let d=await api('/profile').catch(()=>null);if(!still(id))return;let p=d?.profile||d?.user||d||user;main.innerHTML=heading('Profile','Your professional account.')+'<section class="card"><h2>'+esc(p.name||p.full_name||p.business_name||user.name||'Professional')+'</h2><div class="kv"><span>Account</span><span>Professional</span></div><div class="kv"><span>Email</span><span>'+esc(p.email||user.email||'—')+'</span></div><div class="kv"><span>Phone</span><span>'+esc(p.phone||user.phone||'—')+'</span></div><div class="kv"><span>Membership</span><span>'+esc(pro()?'Pro':'Standard')+'</span></div><a class="link" href="https://propulsetechnologies.online/profile">Manage account on website</a></section><button id="logout" class="primary">Sign out</button><p class="muted" style="margin-top:18px;font-size:12px;text-align:center">ProPulse Professionals · 4.0</p>';$('logout').onclick=async()=>{let b=$('logout');b.disabled=true;try{await api('/auth/logout','POST');resetSession();}catch(e){toast(e.message);b.disabled=false}}}
nav.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>switchTab(b.dataset.tab)));$('balance').onclick=()=>switchTab('wallet');modal.addEventListener('click',e=>{if(e.target===modal)closeModal()});window.appBack=()=>{if(authScreen!=='signedin'&&authScreen!=='login')return authBack();if(!modal.hidden){if(busy)return true;closeModal();return true}if(user&&tab!=='leads'){switchTab('leads');return true}return false};
function alertCopy(status){
 if(status==='permission_required')return 'Allow new lead notifications in Android settings.';
 if(status!=='enabled')return 'Device alerts are off. Enable sound and vibration for new matching leads.';
 const mode=nativeBridge()?.deliveryStatus?.();
 const detail={registered:'This phone is registered for Firebase alerts.',connecting:'Connecting to Firebase…',server:'Using periodic checks. The ProPulse push server is unavailable.',config:'Using periodic checks. Firebase setup is incomplete.',token:'Using periodic checks. Check the network and Google Play services.'};
 return 'Device alerts enabled. '+(detail[mode]||'Background delivery depends on Android scheduling.');
}
function alertBanner(full=false){
 const status=nativeBridge()?.alertStatus?.()||'unsupported';
 if(status==='unsupported'||(status==='enabled'&&!full))return '';
 return '<section class="card" id="deviceAlertsCard"><h3>New lead notifications</h3><p class="muted" id="deviceAlertCopy">'+esc(alertCopy(status))+'</p><button class="secondary" type="button" id="deviceAlertsToggle"></button><button class="link" type="button" id="deviceTest" hidden>Send a test alert to this phone</button><p role="status" id="deviceTestResult" hidden></p></section>';
}
function bindAlerts(){
 const bridge=nativeBridge(),b=$('deviceAlertsToggle'),test=$('deviceTest');
 if(!b||!test)return;
 b.onclick=()=>bridge.setAlerts(bridge.alertStatus()!=='enabled');
 test.onclick=async()=>{
  const result=$('deviceTestResult'),deviceId=bridge.alertDeviceId?.();
  if(!deviceId||bridge.alertStatus()!=='enabled'||bridge.deliveryStatus?.()!=='registered')return;
  result.hidden=false;result.textContent='Sending test…';test.disabled=true;
  try{
   const d=await api('/notifications/android-device/test','POST',{deviceId});
   result.textContent=d.accepted?'Firebase accepted the test. Look for a ProPulse test alert on this phone.':'Test could not be sent.';
  }catch(e){result.textContent=e.message||'Could not send a test alert.'}
  finally{test.disabled=false}
 };
 window.onAlertStatus(bridge.alertStatus());
}
window.onAlertStatus=status=>{
 const b=$('deviceAlertsToggle'),copy=$('deviceAlertCopy'),test=$('deviceTest');
 if(!b||!copy)return;
 b.textContent=status==='enabled'?'Turn off device alerts':status==='permission_required'?'Allow notifications':'Enable device alerts';
 copy.textContent=alertCopy(status);
 if(test)test.hidden=status!=='enabled'||nativeBridge()?.deliveryStatus?.()!=='registered';
 if(status!=='enabled'&&$('deviceTestResult'))$('deviceTestResult').hidden=true;
};
setInterval(()=>{if(!document.hidden&&$('deviceAlertsToggle'))window.onAlertStatus(nativeBridge()?.alertStatus?.())},2500);
window.openLeadAlerts=()=>{if(user&&authScreen==='signedin'&&!busy)switchTab('leads')};
let authScreen='login', authGeneration=0, googleAttempt=null, resetInProgress=false, queuedReset=null, appBooted=false;
const nativeBridge=()=>window.ProPulseNative||null;
const passwordValid=p=>typeof p==='string'&&p.length>=8&&p.length<=64&&/[A-Za-z]/.test(p)&&/\d/.test(p)&&new TextEncoder().encode(p).length<=72;
const companyProofKey=id=>'pp-prof-signup-proof-v1-'+String(id);
const proofEmailKey=email=>'pp-prof-signup-pending-'+String(email||'').trim().toLowerCase();
const accountProofNeeded=u=>!!(u&&localGet(companyProofKey(u.id)));
function authStart(screen){authScreen=screen;authGeneration++;googleAttempt=null;nav.hidden=true;$('balance').hidden=true;closeModal(true);window.scrollTo(0,0);return authGeneration}
function authBack(){if(resetInProgress)return true;if(authScreen!=='login'){if(user&&accountProofNeeded(user)){return true}showLogin();return true}return false}
function authCard(h,p,body){return '<section class="card login"><h1>'+esc(h)+'</h1><p class="sub">'+esc(p)+'</p>'+body+'</section>'}
function authError(id,e){if($(id))$(id).innerHTML=errorBox(e)}
function formField(id,label,type='text',attrs=''){return '<label class="label" for="'+id+'">'+label+'</label><input id="'+id+'" name="'+id+'" type="'+type+'" '+attrs+'>'}
function passwordFields(){return formField('newPassword','New password','password','autocomplete="new-password" minlength="8" maxlength="64" required')+formField('confirmPassword','Confirm password','password','autocomplete="new-password" minlength="8" maxlength="64" required')+'<p class="muted"><small>8–64 characters, including a letter and a number.</small></p>'}
function checkPassword(){const p=$('newPassword').value;if(!passwordValid(p))throw new Error('Use 8–64 characters, with a letter and a number.');if(p!==$('confirmPassword').value)throw new Error('Passwords do not match.');return p}
function showForgot(){const gen=authStart('forgot');main.innerHTML=authCard('Forgot password?','We’ll send a secure password reset link to your registered email.','<form id="forgotForm">'+formField('resetEmail','Email address','email','autocomplete="email" required')+'<div id="recoveryError"></div><button class="primary accent" type="submit">Send reset link</button></form><div id="recoveryResult"></div><button id="pasteReset" class="secondary" type="button">I have a reset link</button><button id="backLogin" class="link" type="button">Back to sign in</button>');$('backLogin').onclick=()=>showLogin();$('pasteReset').onclick=()=>showReset();$('forgotForm').onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;$('recoveryError').innerHTML='';try{const d=await api('/auth/forgot-password','POST',{email:$('resetEmail').value.trim().toLowerCase()});if(gen!==authGeneration)return;$('recoveryResult').innerHTML='<p class="note">'+esc(d.message||'If an account exists, check your email for a reset link.')+' Open the link in ProPulse or copy it into this app.</p>';}catch(e){if(gen===authGeneration)authError('recoveryError',e)}finally{if(gen===authGeneration)b.disabled=false}}}
function tokenFromLink(s){try{const u=new URL(s.trim());if(u.origin!=='https://propulsetechnologies.online'||u.pathname!=='/reset-password'||u.search)return '';const token=new URLSearchParams(u.hash.slice(1)).get('token');return /^[a-f0-9]{64}$/i.test(token||'')?token:''}catch{return ''}}
function showReset(token=''){const gen=authStart('reset');main.innerHTML=authCard('Reset password','Set a new password for your professional account.','<form id="resetForm">'+(!token?formField('resetLink','Paste your ProPulse reset link','url','autocomplete="off" required'):'')+passwordFields()+'<div id="recoveryError"></div><button class="primary accent" type="submit">Reset password</button></form><button id="backLogin" class="link" type="button">Back to sign in</button>');$('backLogin').onclick=()=>showLogin();$('resetForm').onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;resetInProgress=true;$('recoveryError').innerHTML='';try{const t=token||tokenFromLink($('resetLink').value);if(!t)throw new Error('Paste the complete ProPulse reset link from your email.');await api('/auth/reset-password','POST',{token:t,password:checkPassword()});if(gen!==authGeneration)return;token='';try{await api('/auth/logout','POST')}catch{}resetSession('Password updated. Sign in with your new password.')}catch(e){if(gen===authGeneration)authError('recoveryError',e)}finally{resetInProgress=false;b.disabled=false}}}
window.openPasswordReset=token=>{if(!/^[a-f0-9]{64}$/i.test(String(token)))return;if(!appBooted){queuedReset=token;return}if(busy){toast('Complete the active payment action before resetting your password.');return}nativeBridge()?.clearSession();showReset(token)};
function selectInput(items,label,required=true){return '<option value="">'+esc(label)+'</option>'+items.filter(x=>safeId(x.id)).map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name||x.state_name||x.city_name||x.service_name||x.industry_name||'')+'</option>').join('')}
function catalogList(d,k){return Array.isArray(d?.[k])?d[k]:arr(d)}
async function showSignup(google=null,seed={}){const gen=authStart('signup');main.innerHTML=authCard('Create professional account','Register to purchase leads that match your services and locations.','<div class="loading">Loading business options…</div><div id="signupError"></div><button id="backLogin" class="link">Back to sign in</button>');$('backLogin').onclick=()=>showLogin();
 try{const keys=['industries','services','subservices','states','cities'];const result=await Promise.all(keys.map(k=>api('/'+k)));if(gen!==authGeneration)return;const [industries,services,subservices,states,cities]=result.map((d,i)=>catalogList(d,keys[i]).filter(x=>x.is_active!==false));if(!industries.length||!services.length||!states.length||!cities.length)throw new Error('Business options are unavailable. Try again later.');
 main.innerHTML=authCard('Create professional account','Your services and locations determine which leads you see.','<form id="signupForm">'+formField('name','Full name','text','autocomplete="name" maxlength="120" required')+formField('email','Email address','email','autocomplete="email" maxlength="254" required')+formField('phone','Mobile number','tel','autocomplete="tel" inputmode="numeric" pattern="[0-9]{10}" maxlength="10" required')+(!google?passwordFields():'<p class="note">Continue with your verified Google account.</p>')+formField('businessName','Business name','text','autocomplete="organization" maxlength="180" required')+'<label class="label" for="businessDetails">About your business</label><textarea id="businessDetails" required maxlength="3000"></textarea><div class="rule"></div><h3>Services you provide</h3><div id="serviceRows"></div><button class="secondary" id="addService" type="button">+ Add service</button><h3 class="section-space">Locations you serve</h3><div id="locationRows"></div><button class="secondary" id="addLocation" type="button">+ Add location</button><div class="rule"></div><label class="label" for="companyProof">Company proof (PDF, JPG or PNG, up to 5 MB)</label><input id="companyProof" type="file" accept="application/pdf,image/jpeg,image/png" required><label class="checkbox"><input id="agree" type="checkbox" required>I agree to ProPulse’s Terms of Service and Privacy Policy.</label><div id="signupError"></div><button id="createProfessional" class="primary accent" type="submit">Create account</button></form><button class="link" id="backLogin" type="button">Back to sign in</button>');
 $('name').value=seed.name||'';$('email').value=seed.email||'';if(google)$('email').readOnly=true;
 function addService(){if($('serviceRows').children.length>=25)return toast('Up to 25 service selections.');const row=document.createElement('div');row.className='selection';row.innerHTML='<label class="label">Industry<select class="industry" required>'+selectInput(industries,'Select industry')+'</select></label><label class="label">Service<select class="service" required disabled><option value="">Select industry first</option></select></label><label class="label">Subservice (optional)<select class="subservice" disabled><option value="">All subservices</option></select></label><button class="link remove" type="button">Remove</button>';const i=row.querySelector('.industry'),s=row.querySelector('.service'),sub=row.querySelector('.subservice');i.onchange=()=>{s.innerHTML=selectInput(services.filter(x=>String(x.industry_id)===i.value),'Select service');s.disabled=!i.value;s.onchange()};s.onchange=()=>{sub.innerHTML=selectInput(subservices.filter(x=>String(x.service_id)===s.value),'All subservices');sub.disabled=!s.value};row.querySelector('.remove').onclick=()=>{if($('serviceRows').children.length>1)row.remove();else toast('At least one service is required.')};$('serviceRows').append(row)}
 function addLocation(){if($('locationRows').children.length>=25)return toast('Up to 25 location selections.');const row=document.createElement('div');row.className='selection';row.innerHTML='<label class="label">State<select class="state" required>'+selectInput(states,'Select state')+'</select></label><label class="label">City<select class="city" required disabled><option value="">Select state first</option></select></label><button class="link remove" type="button">Remove</button>';const s=row.querySelector('.state'),c=row.querySelector('.city');s.onchange=()=>{c.innerHTML=selectInput(cities.filter(x=>String(x.state_id)===s.value),'Select city');c.disabled=!s.value};row.querySelector('.remove').onclick=()=>{if($('locationRows').children.length>1)row.remove();else toast('At least one location is required.')};$('locationRows').append(row)}
 addService();addLocation();$('addService').onclick=addService;$('addLocation').onclick=addLocation;$('backLogin').onclick=()=>showLogin();
 $('signupForm').onsubmit=async e=>{e.preventDefault();const b=$('createProfessional');b.disabled=true;$('backLogin').disabled=true;$('signupError').innerHTML='';let created=null;let email=$('email').value.trim().toLowerCase();try{const p=google?undefined:checkPassword();const serviceList=Array.from($('serviceRows').children,r=>({industryId:Number(r.querySelector('.industry').value),serviceId:Number(r.querySelector('.service').value),subserviceId:Number(r.querySelector('.subservice').value)||null}));const locationList=Array.from($('locationRows').children,r=>({stateId:Number(r.querySelector('.state').value),cityId:Number(r.querySelector('.city').value)}));if(!/^\d{10}$/.test($('phone').value)||!serviceList.every(x=>x.industryId&&x.serviceId)||!locationList.every(x=>x.stateId&&x.cityId))throw new Error('Complete your contact, service and location details.');if(new Set(serviceList.map(x=>JSON.stringify(x))).size!==serviceList.length||new Set(locationList.map(x=>JSON.stringify(x))).size!==locationList.length)throw new Error('Remove duplicate service or location selections.');const file=$('companyProof').files[0];const proof=await companyProofPayload(file);if(!localSet(proofEmailKey(email),true))throw new Error('Free device storage before registering.');const d=await api('/auth/signup','POST',{name:$('name').value.trim(),email,password:p,phone:$('phone').value,businessName:$('businessName').value.trim(),businessDetails:$('businessDetails').value.trim(),role:'business',services:serviceList,locations:locationList,googleCredential:google||undefined});created=d.user;if(!created||created.role!=='business'||!safeId(created.id))throw new Error('Account created response could not be verified. Sign in to resume verification.');localSet(companyProofKey(created.id),true);user=created;await api('/auth/company-proofs','POST',{documents:[proof]});localSet(companyProofKey(created.id),null);localSet(proofEmailKey(email),null);google=null;await acceptUser(created)}catch(err){if(gen!==authGeneration)return;if(created){showProofCompletion(created,'Account created. Upload your company proof to finish registration.');return}if(err.status&&err.status<500)localSet(proofEmailKey(email),null);authError('signupError',err)}finally{b.disabled=false;if($('backLogin'))$('backLogin').disabled=false}};
 }catch(e){if(gen!==authGeneration)return;authError('signupError',e);const retry=document.createElement('button');retry.className='secondary';retry.textContent='Try again';retry.onclick=()=>showSignup(google,seed);$('signupError').after(retry)}
}
async function companyProofPayload(file){if(!file||!['application/pdf','image/jpeg','image/png'].includes(file.type))throw new Error('Choose a PDF, JPG or PNG company proof.');return {name:file.name.slice(0,200),type:file.type,size:file.size,data:await readProof(file)}}
function showProofCompletion(u,msg=''){const gen=authStart('proof');user=u;main.innerHTML=authCard('Finish account registration',msg||'Upload your company proof to continue.','<form id="proofForm"><label class="label" for="companyProof">Company proof (PDF, JPG or PNG)</label><input id="companyProof" type="file" accept="application/pdf,image/jpeg,image/png" required><div id="signupError"></div><button class="primary accent" type="submit">Upload company proof</button></form><button id="proofLogout" class="link">Sign out</button>');$('proofLogout').onclick=async()=>{try{await api('/auth/logout','POST');resetSession()}catch(e){authError('signupError',e)}};$('proofForm').onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;try{const proof=await companyProofPayload($('companyProof').files[0]);await api('/auth/company-proofs','POST',{documents:[proof]});if(gen!==authGeneration)return;localSet(companyProofKey(u.id),null);localSet(proofEmailKey(u.email),null);await acceptUser(u)}catch(err){if(gen===authGeneration)authError('signupError',err)}finally{b.disabled=false}}}
const googleEncode=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const googleDecode=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const googlePayload=t=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(googleDecode(t.split('.')[1])));
function googleReset(message=''){googleAttempt=null;const b=$('googleLogin');if(b)b.disabled=false;$('login')?.querySelector('button[type=submit]')?.removeAttribute('disabled');if($('forgotPassword'))$('forgotPassword').disabled=false;if($('createAccount'))$('createAccount').disabled=false;if($('loginError'))$('loginError').innerHTML=message?errorBox(new Error(message)):'';}
async function startGoogle(){
 const gen=authGeneration,b=$('googleLogin');if(!b||googleAttempt)return;b.disabled=true;$('loginError').innerHTML='';
 try{
  if(!nativeBridge()?.launchGoogleBrowser||!crypto.subtle)throw new Error('Google sign-in requires the installed Android app and an updated Android System WebView.');
  $('login').querySelector('button[type=submit]').disabled=true;$('forgotPassword').disabled=true;$('createAccount').disabled=true;
  const config=await api('/auth/google/config');if(gen!==authGeneration)return;
  if(!/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(config.clientId||''))throw new Error('Google sign-in is not configured on ProPulse.');
  const state=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
  const pair=await crypto.subtle.generateKey({name:'RSA-OAEP',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},false,['encrypt','decrypt']);
  const publicKey=googleEncode(await crypto.subtle.exportKey('spki',pair.publicKey));if(gen!==authGeneration)return;
  googleAttempt={state,gen,privateKey:pair.privateKey,expires:Date.now()+300000};
  $('loginError').innerHTML='<p class="note">Complete Google sign-in in your browser, then select Return to ProPulse. If needed, paste the encrypted return link below.</p><input id="googleReturnLink" type="url" placeholder="Paste encrypted return link" autocomplete="off"><div class="row"><button class="secondary smallbtn" type="button" id="googleFinish">Finish sign-in</button><button class="link" type="button" id="googleCancel">Cancel</button></div>';
  $('googleFinish').onclick=()=>{try{const u=new URL($('googleReturnLink').value.trim());if(u.origin!=='https://propulsetechnologies.online'||u.pathname!=='/android-google/return.html'||u.search)throw new Error();window.onGoogleReturn(u.hash.slice(1));}catch{toast('Paste the complete ProPulse encrypted return link.')}};
  $('googleCancel').onclick=()=>googleReset();
  nativeBridge().launchGoogleBrowser(state,publicKey);
  setTimeout(()=>{if(googleAttempt?.state===state)googleReset('Google sign-in expired. Please try again.')},300000)
 }catch(e){if(gen===authGeneration)googleReset(e.message)}
}
window.onGoogleBrowserError=state=>{if(googleAttempt?.state===state)googleReset('Unable to open a browser. Install or update Chrome and try again.')};
window.onGoogleReturn=async envelope=>{
 const a=googleAttempt;if(!a||a.gen!==authGeneration||typeof envelope!=='string'||envelope.length>16000)return;
 const parts=envelope.split('.');if(parts.length!==4||parts[0]!==a.state||a.expires<Date.now()||a.processing||!/^[\w-]{342}$/.test(parts[1])||!/^[\w-]{16}$/.test(parts[2])||!/^[\w-]{20,15000}$/.test(parts[3]))return;
 a.processing=true;let credential;
 try{
  const raw=await crypto.subtle.decrypt({name:'RSA-OAEP'},a.privateKey,googleDecode(parts[1]));
  const aes=await crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['decrypt']);
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:googleDecode(parts[2]),additionalData:new TextEncoder().encode('propulse-professionals-google-v1:'+a.state)},aes,googleDecode(parts[3]));
  credential=new TextDecoder('utf-8',{fatal:true}).decode(bytes);if(credential.length>10000||!/^[-\w]+\.[-\w]+\.[-\w]+$/.test(credential)||googlePayload(credential).nonce!==a.state)throw new Error('Invalid sign-in response');
  if(googleAttempt!==a||authGeneration!==a.gen)return;googleAttempt=null;
  $('loginError').innerHTML='<p class="note">Verifying your Google account…</p>';
  const d=await api('/auth/google','POST',{credential,remember:$('remember')?.checked!==false});if(authGeneration!==a.gen)return;await acceptUser(d.user);
 }catch(e){
  if(authGeneration!==a.gen)return;
  if(e.status===404&&credential){try{const profile=googlePayload(credential);if(profile.email){showSignup(credential,{name:profile.name,email:profile.email});return}}catch{}}
  googleReset(e.status?e.message:'Google sign-in could not be verified. Please start again.')
 }
};

(async()=>{try{let d=await api('/auth/session');if(d.authenticated&&d.user)await acceptUser(d.user);else showLogin()}catch(e){showLogin(e.message)}finally{appBooted=true;if(queuedReset){const t=queuedReset;queuedReset=null;window.openPasswordReset(t)}}})();
