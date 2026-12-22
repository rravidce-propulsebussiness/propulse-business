(() => {
  if (window !== top || !window.ProPulseAndroid) return;
  const pending = new Map();
  let seq = 0, owner = '', epoch = 0, syncing = false, failures = 0, timer;
  let verified = false, enabled = true, expires=0, expiryTimer;
  function lease(issued=Date.now()){
    expires=issued+900000;
    clearTimeout(expiryTimer);
    expiryTimer=setTimeout(expire,Math.max(1,expires-Date.now()));
  }
  function expire(){
    if(owner && Date.now()>=expires){
      document.documentElement.style.visibility='hidden';
      location.replace('/login');
    }
  }
  document.addEventListener('visibilitychange',expire);
  const api = '/api/';
  const network = window.fetch.bind(window);
  const post = value => window.ProPulseAndroid.postMessage(JSON.stringify(value));
  window.ppReply = response => {
    const item = pending.get(response.request);
    if (!item) return;
    pending.delete(response.request);
    clearTimeout(item.timer);
    if (response.error) item.reject(Error('Private storage unavailable'));
    else item.resolve(response.value ? JSON.parse(response.value) : null);
  };
  function storage(op,name='',value=null) {
    const request = String(++seq);
    return new Promise((resolve,reject)=>{
      const timer = setTimeout(()=>{ pending.delete(request); reject(Error('Storage timeout')); },4500);
      pending.set(request,{resolve,reject,timer});
      post({action:'vault',op,name,request,owner,user:op==='login'?value:null,value:JSON.stringify(value)});
    });
  }
  const get = key => storage('get',key);
  const put = (key,value) => storage('put',key,value);
  const remove = name => storage('delete',name);
  const response = data => new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
  const offline = () => new Response(JSON.stringify({error:'Reconnect to complete this action.',code:'OFFLINE'}),{status:503});
  let label = '';
  function show(message) {
    label=message;
    let box=document.getElementById('pp-sync-state');
    if (!box && document.body) {
      box=document.createElement('div');
      box.id='pp-sync-state';
      box.setAttribute('role','status');
      box.style.cssText='position:fixed;bottom:0;left:0;right:0;background:#132f47;color:white;text-align:center;font:12px sans-serif;padding:6px;z-index:2147483600;pointer-events:none';
      document.body.append(box);
    }
    if(box){box.hidden=!label;box.textContent=label}
  }
  function schedule(delay=1000){
    clearTimeout(timer);
    if(enabled && owner && navigator.onLine) timer=setTimeout(sync,delay);
  }
  function reset() {
    clearTimeout(expiryTimer); show(''); epoch++; owner=''; verified=false; enabled=true;
    clearTimeout(timer);
    post({action:'scheduleReads',enabled:false});
    post({action:'owner',id:''});
    return storage('clear').catch(()=>show('Unable to clear local data'));
  }
  async function session(user) {
    const next = user && ['business','lead_partner'].includes(user.role) ? user.role+':'+user.id : '';
    if(!next){await reset(); verified=!!user;return}
    if(next!==owner)epoch++;
    owner=next;lease();
    verified=true;
    post({action:'owner',id:user.role==='business'?String(user.id):''});
    const current=epoch;
    try {
      await storage('login','',{id:user.id,role:user.role,name:user.name,email:user.email});
      if(current!==epoch)return;
      enabled=(await get('draft:sync-enabled'))!==false;
      schedule();
    } catch { show('Local storage unavailable. Online mode only.'); }
  }
  // Use only server-returned GET projections. Never save a raw marketplace row.
  function allowedRoute(path){
    return owner.startsWith('business:')? /^\/(professionals|purchased-leads|professional-requests|wallet|membership|profile|notifications)$/.test(path):
      owner.startsWith('lead_partner:')&&/^\/lead-partner\/(dashboard|inventory|pricing|reports|notifications)$/.test(path);
  }
  async function restore(){
    if(location.pathname!=='/login'||location.search||!owner)return;
    const start=epoch;
    const route=await get('view:last-route').catch(()=>null);
    if(start===epoch&&allowedRoute(route)&&location.pathname==='/login')history.replaceState(null,'',route);
  }
  function track(path){
    if(!allowedRoute(path))return;
    const start=epoch;
    put('view:last-route',path).catch(()=>{});
    let timer,disposed=false,frame,changed=false;
    const key='view:scroll:'+path;
    function save(){
      if(!disposed&&start===epoch&&location.pathname===path)put(key,scrollY).catch(()=>{});
    }
    function scroll(){clearTimeout(timer);timer=setTimeout(save,250)}
    function interaction(){changed=true}
    get(key).then(y=>{
      if(!Number.isFinite(y)||y<1)return;
      const deadline=performance.now()+2000;
      function attempt(){
        if(disposed||changed||start!==epoch||location.pathname!==path)return;
        if(document.documentElement.scrollHeight>=y+innerHeight)scrollTo(0,y);
        else if(performance.now()<deadline)frame=requestAnimationFrame(attempt);
      }
      attempt();
    }).catch(()=>{});
    addEventListener('scroll',scroll,{passive:true});
    addEventListener('touchstart',interaction,{passive:true});
    return ()=>{disposed=true;cancelAnimationFrame(frame);clearTimeout(timer);removeEventListener('scroll',scroll);removeEventListener('touchstart',interaction)};
  }
  const safeFields=new Set('id industry_id service_id subservice_id industry_name service_name subservice_name state_name city_name state_id city_id lead_type status created_at buyer_slots_remaining price sale_price is_exclusive'.split(' '));
  function project(data,path){
    if(path!=='leads')return JSON.parse(JSON.stringify(data,(key,value)=>{
      if(/password|token|secret|credential|authorization|signature|private_key/i.test(key))return;
      if(typeof value==='string'&&/[?&](token|signature|x-amz-signature|key|sig)=/i.test(value))return;
      return value;
    }));
    const clean=row=>Object.fromEntries(Object.entries(row).filter(([k,v])=>safeFields.has(k)&&typeof v!=='object'));
    if(Array.isArray(data))return data.map(clean);
    const result={};
    for(const k of ['items','data','leads'])if(Array.isArray(data[k]))result[k]=data[k].map(clean);
    for(const k of ['page','limit','total','pages','hasNext'])if(['number','boolean'].includes(typeof data[k]))result[k]=data[k];
    if(data.pagination)result.pagination=data.pagination;
    return result;
  }
  const reference=/^(industries|cities|states|services|subservices|notifications|notifications\/unread-count)$/;
  async function openDocument(url,generated){
    const start=epoch;
    const bytes=new TextEncoder().encode(url.href);
    const digest=crypto.subtle.digest('SHA-256',bytes);
    // Start blob reads immediately, before the caller revokes the object URL.
    const source=generated?network(url.href):null;
    const key='document:'+Array.from(new Uint8Array(await digest),x=>x.toString(16).padStart(2,'0')).join('');
    if(start!==epoch)return;
    const saved=generated?null:await get(key);
    if(!saved||navigator.onLine){
      const res=await (source||network(url.href,{credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(20000)}));
      if(!res.ok||start!==epoch){
        if(start===epoch&&[403,404,401].includes(res.status))await remove(key);
        throw Error();
      }
      const type=res.headers.get('content-type')?.split(';')[0];
      if(!['application/pdf','image/png','image/jpeg','image/webp','text/csv'].includes(type))throw Error();
      const reader=res.body.getReader(),chunks=[];
      let size=0;
      for(;;){
        const {done,value}=await reader.read();
        if(done)break;
        if((size+=value.length)>1000000){await reader.cancel();throw Error()}
        chunks.push(value);
      }
      const data=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result.split(',')[1]);
        reader.onerror=reject;
        reader.readAsDataURL(new Blob(chunks,{type}));
      });
      if(start!==epoch)return;
      await put(key,{data,type});
    }
    if(start===epoch)post({action:'document',name:key,owner});
  }
  document.addEventListener('click',event=>{
    const a=event.target.closest?.('a[href]');
    if(!owner||!a||event.defaultPrevented)return;
    const url=new URL(a.href,location.href);
    const generated=url.protocol==='blob:'&&a.download.toLowerCase().endsWith('.csv');
    if(url.origin!==location.origin||(!generated&&!/^\/uploads\/.+\.(pdf|jpe?g|webp|png)$/i.test(url.pathname)))return;
    event.preventDefault();
    openDocument(url,generated).catch(()=>show('Document unavailable. Reconnect or choose a supported file up to 1 MB.'));
  },true);
  function allowed(path){
    if(!owner)return false;
    if(reference.test(path))return true;
    return owner.startsWith('business:') ?
      /^(leads|leads\/purchased|profile|profile\/project-callbacks|profile\/project-quote-requests|wallet|wallet\/history|wallet\/topups\/history|payments\/membership\/current)$/.test(path) :
      /^lead-partner\/(me|dashboard|inventory|reports|pricing|transactions)$/.test(path);
  }
  async function sync(manual=false){
    if(syncing||(!enabled&&!manual)||!owner||!navigator.onLine){
      if(manual)show(syncing?'Sync already running':'Reconnect to sync');
      return;
    }
    syncing=true;
    const account=owner,start=epoch;
    const valid=()=>start===epoch&&account===owner&&(manual||enabled);
    try{
      const me=await network('/api/auth/session',{credentials:'include',cache:'no-store',signal:AbortSignal.timeout(12000)});
      if(!valid())return;
      if(me.status===401){await reset();location.replace('/login');return}
      if(!me.ok)throw Error();
      const data=await me.json();
      if(!valid())return;
      if(!data.authenticated || data.user.role+':'+data.user.id!==account){await reset();location.replace('/login');return}
      await storage('login','',{id:data.user.id,role:data.user.role,name:data.user.name,email:data.user.email});
      if(!valid())return;
      lease();const restored=!verified;
      verified=true;
      const queue=await get('queue:reads')||[];
      for(const id of queue){
        if(!valid())return;
        const res=await network('/api/notifications/'+id+'/read',{method:'PATCH',credentials:'include',
          headers:{'X-ProPulse-Owner':account},signal:AbortSignal.timeout(10000)});
        if(!res.ok&&res.status!==404)throw Error();
        if(!valid())return;
        await changeQueue(id,false);
      }
      if(!valid())return;
      let cursor=await get('queue:cursor')||'0';
      for(let i=0;i<5&&valid();i++){
        const res=await network('/api/notifications/mobile-changes?after='+cursor,{credentials:'include',signal:AbortSignal.timeout(10000)});
        if(res.status===404)break;
        if(!res.ok)throw Error();
        const page=await res.json();
        if(!valid()||page.owner!==account||!Array.isArray(page.changes))return;
        for(const change of page.changes){
          if(!valid())return;
          const key='notification:'+change.id;
          if(change.deleted)await remove(key);else await put(key,change);
          cursor=change.version;
        }
        if(!valid())return;
        await put('queue:cursor',cursor);
        if(page.changes.length)window.dispatchEvent(new Event('pp-feed-changed'));
        if(!page.more)break;
      }
      failures=0;
      if(manual&&valid())show('Notification sync completed');
      else if(restored&&valid())show('Connected. Refresh saved views for current values.');
    }catch{if(manual)show('Sync interrupted. Pending changes are saved.');failures=Math.min(6,failures+1)}
    finally{syncing=false;schedule(failures?5000*2**failures:120000)}
  }
  let writes=Promise.resolve();
  function changeQueue(id,add){
    const start=epoch;
    writes=writes.catch(()=>{}).then(async()=>{
      if(start!==epoch)throw Error();
      const ids=new Set(await get('queue:reads')||[]);
      if(start!==epoch)throw Error();
      if(add)ids.add(id);else ids.delete(id);
      await put('queue:reads',[...ids]);
      if(add&&enabled&&start===epoch)post({action:'scheduleReads',enabled});
    });
    return writes;
  }
  async function cached(key,start){
    const entry=await get(key).catch(()=>null);
    if(start!==epoch||!entry)return null;
    show('Saved view · '+new Date(entry.at).toLocaleTimeString()+' · Reconnect to verify values');
    if(key.startsWith('view:notifications?')&&entry.body.items){
      const pendingReads=new Set(await get('queue:reads')||[]);
      const items=await Promise.all(entry.body.items.map(async row=>{
        const change=await get('notification:'+row.id);
        if(change?.deleted)return null;
        const updated={...row,...change};
        if(pendingReads.has(String(row.id)))updated.read_at=updated.read_at||new Date().toISOString();
        return updated;
      }));
      if(start!==epoch)return null;
      entry.body.items=items.filter(Boolean);
    }
    return response(entry.body);
  }
  async function resume(){
    const record=await storage('session').catch(()=>null);
    if(!record || localStorage.getItem('pp-signed-out'))return offline();
    if(Date.now()-record.issued>=900000)return offline();
    owner=record.owner;lease(record.issued);verified=false;
    enabled=(await get('draft:sync-enabled').catch(()=>false))!==false;
    show('Offline · Saved data only · Transactions unavailable');
    await restore();
    schedule(5000);
    return response({authenticated:true,user:record.user});
  }
  window.fetch=async(input,init={})=>{
    const url=new URL(input?.url||input,location.href);
    if(url.origin!==location.origin||!url.pathname.startsWith(api))return network(input,init);
    const path=url.pathname.slice(api.length),method=(init.method||input?.method||'GET').toUpperCase();
    const auth=path.startsWith('auth/'),boot=path==='auth/session';
    if(path==='auth/logout'){
      localStorage.setItem('pp-signed-out','1');
      await reset();
      try{return await network(input,{...init,signal:AbortSignal.timeout(3000)})}
      finally{post({action:'logout'})}
    }
    if(boot&&localStorage.getItem('pp-signed-out'))return response({authenticated:false});
    if(owner&&Date.now()>=expires){expire();return offline()}
    const start=epoch, key='view:'+path+url.search;
    const cacheable=method==='GET'&&allowed(path);
    const read=path.match(/^notifications\/(\d+)\/read$/);
    if(!navigator.onLine||(!verified&&owner&&!auth)){
      if(boot)return resume();
      if(cacheable)return await cached(key,start)||offline();
      if(read&&method==='PATCH'&&owner){
        await changeQueue(read[1],true);
        show('Read status saved locally · Pending sync');
        return response({pending:true});
      }
      if(method!=='GET'||owner&&!verified)return offline();
    }
    // Prefer cached catalogs immediately. Availability and balances always consult the server online.
    if(cacheable&&/^(cities|industries|states|services|subservices)$/.test(path)){
      const saved=await get(key).catch(()=>null);
      if(start!==epoch)return offline();
      if(saved&&Date.now()-saved.at<300000)return response(saved.body);
    }
    let res;
    try{
      const opts=boot?{...init,signal:AbortSignal.timeout(3500)}:init;
      res=await network(input,opts);
    }catch(e){
      if(start!==epoch)return offline();
      if(boot)return resume();
      if(cacheable&&!init.signal?.aborted)return await cached(key,start)||offline();
      throw e;
    }
    if(start!==epoch&&!auth)return offline();
    if(res.status>=500){
      if(boot)return resume();
      if(cacheable)return await cached(key,start)||res;
    }
    if(res.status===401&&path!=='auth/login'&&path!=='auth/google'){
      const locked=Boolean(owner);
      await reset();
      if(locked)location.replace('/login');
    }
    if(res.status===403&&cacheable)await remove(key).catch(()=>{});
    if(res.ok&&(boot||/^auth\/(login|google|signup)$/.test(path))){
      const data=await res.clone().json();
      if(start!==epoch)return offline();
      if(!boot&&data.user)localStorage.removeItem('pp-signed-out');
      await session(data.user);
      if(boot)await restore();
    }else if(cacheable&&res.ok){
      res.clone().json().then(data=>{
        if(start===epoch&&!data.degraded&&!data.unavailable)
          return put(key,{at:Date.now(),body:project(data,path)});
      }).catch(()=>show('Could not save this view offline'));
    }
    return res;
  };
  addEventListener('online',()=>schedule(300));
  addEventListener('offline',()=>show('Offline · Saved data only · Transactions unavailable'));
  addEventListener('pageshow',()=>schedule());
  window.ppLocal={
    track,
    getDraft:name=>owner?get('draft:'+name):Promise.resolve(null),
    saveDraft:(name,value)=>put('draft:'+name,value),
    discard:name=>remove('draft:'+name),
    async toggle(value){await put('draft:sync-enabled',value);enabled=value;post({action:'scheduleReads',enabled});schedule()},
    control:action=>post({action}),sync,
    enabled:()=>enabled
  };
})();
