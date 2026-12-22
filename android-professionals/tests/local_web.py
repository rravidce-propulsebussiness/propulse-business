"""Exercise the APK assets in Chromium with a simulated bridge and isolated HTTP fixtures."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import os
root=Path(__file__).resolve().parents[1]
web=root/'app/build/generated/local/web'
assets=root/'app/src/main/nativeAssets'
html=(web/'index.html').read_text()
bridge="""window.ProPulseAndroid={postMessage(s){
 const q=JSON.parse(s);
 if(q.action==='google')window.pick=q;
 if(q.action==='document'){window.opened=q.name;document.body.dataset.docReady='true'}
 if(q.action!=='vault')return;
 q.op=q.op.replace('public-','');
 const key=q.owner+'-'+q.name;
 let value;
 if(q.op==='login')sessionStorage.session=JSON.stringify({owner:q.owner,user:q.user,issued:Date.now()});
 if(q.op==='clear')sessionStorage.clear();
 if(q.op==='session')value=sessionStorage.session;
 if(q.op==='put')sessionStorage[key]=q.value;
 if(q.op==='get')value=sessionStorage[key];
 if(q.op==='delete')sessionStorage.removeItem(key);
 queueMicrotask(()=>this.onmessage({data:JSON.stringify({request:q.request,value})}));
}};""" + (assets/'native.js').read_text()+'\n'+(assets/'offline.js').read_text()
from urllib.parse import urlparse
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROME_PATH'],args=['--no-sandbox'])
 for role,dest in [('admin','/admin'),('lead_partner','/lead-partner'),('business','/leads')]:
  for mode in ['google','email']:
   p=b.new_page(viewport={'width':390,'height':840})
   p.on('pageerror',lambda e:print(str(e)[:100]))
   p.add_init_script(bridge)
   fixture={'signed':False,'payments':0}
   user={'id':12,'role':role,'name':'Demo','email':'demo@example.org'}
   def handle(r):
    url=urlparse(r.request.url)
    path=url.path
    if url.hostname!='propulsetechnologies.online':return r.abort()
    if r.request.resource_type=='document':return r.fulfill(content_type='text/html',body=html)
    f=(web/path.lstrip('/')).resolve()
    if web in f.parents and f.is_file():return r.fulfill(path=f)
    if path=='/api/auth/session':return r.fulfill(json={'authenticated':fixture['signed'],'user':user if fixture['signed'] else None})
    if path=='/api/leads/91/purchase':
     fixture['payments']+=1
     return r.abort()
    if path=='/api/notifications/mobile-operation':return r.fulfill(json={'status':'completed'})
    if path=='/uploads/fixture.pdf':return r.fulfill(content_type='application/pdf',body=b'%PDF-1.7'+b'x'*1100000)
    if path=='/api/customer-flows/build':return r.fulfill(json={'flowType':'requirement','versionId':1,'flowToken':'hidden'})
    if path=='/api/wallet':return r.fulfill(json={'balance':74})
    if path=='/api/leads':return r.fulfill(json={'items':[{'id':2,'customer_phone':'hidden','service_name':'Interior'}]})
    if path.endswith('/auth/google/config'):return r.fulfill(json={'clientId':'123-example.apps.googleusercontent.com'})
    if path in ['/api/auth/google','/api/auth/login']:
     fixture['signed']=True
     return r.fulfill(json={'user':user})
    return r.fulfill(json={'authenticated':False})
   p.route('**/*',handle)
   p.goto('https://propulsetechnologies.online/login')
   try:
    p.wait_for_selector('.google-button-wrap button',timeout=60000)
    print('login ready ms',round(p.evaluate('performance.now()')))
    if mode=='google':
     p.click('.google-button-wrap button',timeout=1500)
     p.evaluate('''()=>ProPulseAndroid.onmessage({data:JSON.stringify({state:pick.state,token:'a.'+btoa(JSON.stringify({nonce:pick.state}))+'.b'})})''')
    else:
     p.fill('input[type=email]','demo@example.org',timeout=1200);p.fill('input[type=password]','Testing123',timeout=1200);p.press('input[type=password]','Enter')
    p.wait_for_url('**'+dest,timeout=15000);print('PASS',role,mode,p.url,flush=True)
    if role=='business':
     p.wait_for_url('**/professionals',timeout=10000)
     p.evaluate('''async()=>{await fetch('/api/wallet');await fetch('/api/leads');await fetch('/api/customer-flows/build')}''')
     p.evaluate('''()=>{const a=document.createElement('a');a.href='/uploads/fixture.pdf';document.body.append(a);a.click()}''')
     p.wait_for_selector('body[data-doc-ready]',state='attached',timeout=5000)
     assert p.evaluate('''()=>JSON.parse(sessionStorage['business:12-'+window.opened]).count''')==3
     for i in range(2):
      assert p.evaluate('''async()=> (await fetch('/api/leads/91/purchase',{method:'POST',headers:{'Idempotency-Key':'test-payment-91'},body:'{}'})).status''')==409
     assert fixture['payments']==1
     print('PASS three encrypted-storage chunks and interrupted purchase reconciliation without replay')
     assert p.evaluate("()=>Object.keys(sessionStorage).some(k=>k.endsWith('view:leads'))")
     assert p.evaluate('''async()=> (await ppLocal.preview('/leads')).body.items[0]._savedOnly''')
     assert p.evaluate('''async()=> await ppLocal.preview('/admin/payments')''') is None
     p.context.set_offline(True)
     assert p.evaluate('''async()=> (await (await fetch('/api/customer-flows/build')).json())''')=={'flowType':'requirement','versionId':1}
     assert p.evaluate('''async()=> (await (await fetch('/api/wallet')).json()).balance''')==74
     assert p.evaluate('''async()=> (await (await fetch('/api/leads')).json()).items[0]''')=={'id':2,'service_name':'Interior','_savedOnly':True}
     assert p.evaluate('''async()=> (await fetch('/api/leads/2/purchase',{method:'POST'})).status''')==503
     assert p.evaluate('''async()=> (await (await fetch('/api/notifications/2/read',{method:'PATCH'})).json()).pending''')
     assert p.evaluate('''async()=> (await (await fetch('/api/auth/session')).json()).user.role''')=='business'
     p.evaluate('''async()=>{try{await fetch('/api/auth/logout',{method:'POST'})}catch{}}''')
     assert p.evaluate('''async()=> (await (await fetch('/api/auth/session')).json()).authenticated''')==False
     assert p.evaluate('''async()=> await ppLocal.preview('/leads')''') is None
     print('PASS saved views, lead masking, transaction block, read queue, offline session, logout')
   except:
    print(p.url);raise
   p.close()
