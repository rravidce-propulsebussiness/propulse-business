"""Browser regression tests for the packaged mobile UI. All fixture transactions are simulated."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import copy,json,os,time,base64
ROOT=Path(__file__).resolve().parents[1]/'app/src/main/assets'
BASE='https://propulsetechnologies.online'
ASSET=BASE+'/__propulse_android__/index.html'
BROWSER=os.environ.get('CHROME_PATH','')
PNG=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p2sAAAAASUVORK5CYII=')
U={'id':100,'role':'business','email':'qa@example.invalid','name':'QA Account'}
LEAD={'id':1,'status':'available','industry_name':'Construction','service_name':'Residential construction','city_name':'Hyderabad','customer_name':'Private customer','customer_phone':'9999999999','pricing':{'shares':[{'shares':3,'normal':699,'pro':399}]},'buyer_slots_remaining':3,'is_pro_member':False}
TEST={'id':2,'status':'available','customer_name':'NOT FOR SALE','service_name':'Internal test','pricing':{'shares':[{'shares':1,'normal':1}]}}
LOCK={'id':3,'status':'available','service_name':'Exclusive project','is_exclusive':True,'exclusive_can_buy':False,'pricing':{'shares':[{'shares':1,'normal':100,'pro':50}]}}
PURCHASED={**LEAD,'lead_id':1,'customer_name':'Authorized client','crm_status':'new','requirement':'Build a home'}
class Fixture:
 def __init__(self):
  self.user=copy.deepcopy(U);self.authed=False;self.balance=1000;self.online=False;self.offline=True;self.owned=False;self.degraded=False;self.purchase_mode='paid';self.gateway_processing=False;self.gateway_mismatch=False;self.gateway_error=False;self.topup_error=False;self.topup_commit_error=False;self.manual_reference_error=False;self.payment_status=None;self.manual_ref=None;self.topups=[];self.calls=[];self.last_razorpay=None;self.confirmed=0;self.ledger=[];self.bad_logout=False;self.expire=False;self.notify_read=False;self.lead_ambiguous=False;self.price_changed=False;self.fail_options=0;self.fail_history=False
 def route(self,r):
  url=r.request.url
  if not url.startswith(BASE):
   raise AssertionError('Unexpected external request in manual-only app: '+url)
  path=url.removeprefix(BASE).split('?')[0];method=r.request.method
  if path.startswith('/__propulse_android__/'):
   f=ROOT/path.split('/')[-1];r.fulfill(status=200,body=f.read_bytes(),content_type={'.html':'text/html','.css':'text/css','.js':'application/javascript'}[f.suffix]);return
  body=json.loads(r.request.post_data) if r.request.post_data else None
  idem=r.request.headers.get('idempotency-key')
  self.calls.append((path,method,body,idem))
  status=200;v={}
  if path=='/api/auth/session':v={'authenticated':self.authed,'user':self.user if self.authed else None}
  elif path=='/api/auth/login':self.authed=True;v={'user':self.user}
  elif path=='/api/auth/logout':self.authed=False;r.fulfill(status=204,body='');return
  elif self.expire:status=401;v={'error':'Authentication required'}
  elif path=='/api/leads':v={'degraded':True,'message':'Server starting'} if self.degraded else {'items':([TEST,LOCK] if self.owned else [LEAD,TEST,LOCK]),'pagination':{'hasNext':False}}
  elif path=='/api/industries':v=[{'id':9,'name':'Construction'}]
  elif path=='/api/cities':v=[{'id':24,'name':'Hyderabad'}]
  elif path=='/api/wallet':v={'balance':self.balance}
  elif path=='/api/payments/membership/current':v={'isPro':False}
  elif path=='/api/payment-receiving-details/options':
   if self.fail_options>0:self.fail_options-=1;status=503;v={'error':'Payment settings temporarily unavailable'}
   else:v={'onlineEnabled':self.online,'onlineDisplayMode':'live' if self.online else 'coming_soon','gatewayConfigured':self.online,'offlineEnabled':self.offline}
  elif path=='/api/payment-receiving-details':v=[{'id':1,'label':'QA bank','method_type':'upi','upi_id':'qa@example','account_name':'QA', 'is_active':True}] if self.offline else []
  elif path=='/api/leads/1' and method=='GET':
   v=copy.deepcopy(LEAD)
   if self.price_changed:v['pricing']['shares'][0]['normal']=999
  elif path=='/api/leads/1/purchase':
   assert idem and len(idem)>=8
   assert body['shares']==3
   if self.lead_ambiguous:
    self.lead_ambiguous=False;self.price_changed=False;self.fail_options=0;self.fail_history=False;self.payment_status='pending';self.payment_id=42
    status=503;v={'error':'Temporary response failure'}
   elif self.purchase_mode=='paid':
    self.owned=True;self.balance=301;v={'id':5,'lead_id':1,'payment_id':42,'status':'paid','requires_external_payment':False}
   else:
    self.payment_status='pending';self.payment_id=42;v={'id':5,'lead_id':1,'payment_id':42,'status':'pending_payment','requires_external_payment':True,'external_amount':699,'wallet_amount':0}
  elif path=='/api/leads/purchased':v=[PURCHASED] if self.owned else []
  elif path=='/api/leads/1/crm':assert body['status']=='contacted';v={'success':True}
  elif path=='/api/wallet/history':
   direct=[]
   if self.payment_status:direct=[{'id':'direct-42','source':'direct','kind':'direct','payment_id':42,'purchase_id':1 if self.purchase_mode!='wallet' else 55,'purchase_type':'lead' if self.purchase_mode!='wallet' else 'wallet_topup','payment_method':'gateway' if self.purchase_mode=='gateway' or self.purchase_mode=='wallet' else 'manual','status':self.payment_status,'amount':699 if self.purchase_mode!='wallet' else 100,'external_amount':699 if self.purchase_mode!='wallet' else 100,'manual_reference':self.manual_ref,'created_at':'2026-12-19T14:00:00Z'}]
   v={'combined':direct,'has_more':False}
   if self.fail_history:status=503;v={'error':'Payment status temporarily unavailable'}
  elif path=='/api/wallet/topups/history':v=self.topups
  elif path=='/api/wallet/topups':
   assert idem and body['amount']==100 and body['reference']=='QA-REFERENCE' and body['proof_url'].startswith('data:image/png;base64,')
   if self.topup_error:
    self.topup_error=False;status=503;v={'error':'Temporary response failure'}
   elif self.topup_commit_error:
    self.topup_commit_error=False;self.topups=[{'id':55,'status':'pending','reference':body['reference'],'amount':100}]
    status=503;v={'error':'Temporary response failure'}
   else:
    self.topups=[{'id':55,'status':'pending','reference':body['reference'],'amount':100}];v={'id':55,'status':'pending','amount':100}
  elif path=='/api/payments/42/reference':
   assert body['manualReference']=='QA-REFERENCE' and body['proofUrl'].startswith('data:image/png;base64,')
   self.manual_ref=body['manualReference'];v={'id':42,'status':'pending','manual_reference':self.manual_ref}
  elif path=='/api/notifications':v={'items':[{'id':9,'title':'Notice','message':'Example','is_read':self.notify_read}]}
  elif path=="/api/notifications/9/read" and method=="PATCH":self.notify_read=True;v={}
  elif path=='/api/profile':v={'id':1,'business_name':'QA Account'}
  else:status=404;v={'error':'Fixture path not implemented '+path}
  r.fulfill(status=status,json=v)
 def count(self,path,method='POST'):return sum(1 for c in self.calls if c[0]==path and c[1]==method)
def login(page,f):
 page.goto(ASSET);page.locator('#email').fill('qa@example.invalid');page.locator('#password').fill('test-password');page.locator('#login button').click()
 if f.user['role']=='business' and not f.degraded:page.get_by_role('heading',name='Find leads').wait_for()
def wait(page,text):page.get_by_text(text,exact=False).first.wait_for(timeout=12000)
def lead_buy(page):
 page.locator('[data-buy="0"]').click();page.locator('#confirm').wait_for();page.locator('#confirm').click()
def proof(page):
 page.locator('#utr').fill('QA-REFERENCE');page.locator('#proof').set_input_files({'name':'qa.png','mimeType':'image/png','buffer':PNG});page.locator('#paidConfirm').check()
def scenario(browser,name,fn,width=390):
 f=Fixture();ctx=browser.new_context(viewport={'width':width,'height':844},device_scale_factor=1,is_mobile=True,has_touch=True)
 ctx.route('**/*',f.route)
 pg=ctx.new_page();pg.set_default_timeout(12000);errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
 try:fn(pg,f);assert not errors,errors;print('PASS',name,flush=True)
 finally:ctx.close()

def wallet_paid(p,f):
 login(p,f);assert not p.get_by_text('Internal test').count();assert not p.get_by_text('9999999999').count();assert p.get_by_text('Pro early access').is_disabled();assert p.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
 lead_buy(p);wait(p,'Authorized client');p.locator('[data-detail]').click();wait(p,'Call 9999999999');p.locator('select[name=status]').select_option('contacted');p.get_by_text('Save follow-up').click();wait(p,'Follow-up saved.');assert f.count('/api/leads/1/purchase')==1
 p.locator('[data-tab=notifications]').click();p.get_by_text('Mark read',exact=True).click();wait(p,'Notice');assert f.notify_read
 p.locator('[data-tab=profile]').click();p.locator('#logout').click();wait(p,'Welcome back.')

def manual_lead(p,f):
 f.balance=0;f.purchase_mode='manual';login(p,f);lead_buy(p);p.locator('#manualPay').wait_for();p.locator('#manualPay').click();wait(p,'Submit payment proof');proof(p);p.locator('#manualSubmit').click();wait(p,'Proof submitted for manual verification.');assert not f.owned;assert f.count('/api/payments/42/reference')==1;assert f.count('/api/leads/1/purchase')==1;p.locator('[data-tab=mine]').click();wait(p,'No purchased leads yet')

def manual_wallet(p,f):
 f.balance=0;login(p,f);p.locator('[data-tab=wallet]').click();p.locator('#topup').click();p.locator('#amount').fill('100');p.locator('#topupPay').click();wait(p,'Recharge by transfer')
 p.locator('#utr').fill('QA-REFERENCE');p.locator('#proof').set_input_files({'name':'fake.png','mimeType':'image/png','buffer':b'not a PNG'});p.locator('#paidConfirm').check();p.locator('#manualTopupPay').click();wait(p,'does not match');assert f.count('/api/wallet/topups')==0
 proof(p);p.locator('#manualTopupPay').click();wait(p,'Recharge request submitted');assert f.count('/api/wallet/topups')==1;wait(p,'Wallet recharge requests')

def open_topup(p):
 p.locator('[data-tab=wallet]').click();p.locator('#topup').click();p.locator('#amount').fill('100');p.locator('#topupPay').click();wait(p,'Recharge by transfer')

def manual_only(p,f):
 f.online=True;f.balance=0;f.purchase_mode='manual';login(p,f);open_topup(p);assert not p.get_by_text('Online checkout').count();assert not p.locator('#payMethod').count()
 href=p.locator('[data-upi]').get_attribute('href');assert href.startswith('upi://pay?') and 'pa=qa%40example' in href and 'am=100.00' in href and 'cu=INR' in href
 assert all('gateway' not in x[0] for x in f.calls);assert f.count('/api/wallet/topups')==0

def draft_recovery(p,f):
 f.balance=0;login(p,f);open_topup(p);p.reload();wait(p,'Unresolved payment');p.locator('#resume').click();wait(p,'Recharge by transfer')
 assert '₹100.00' in p.locator('#modalContent').inner_text() or '₹100' in p.locator('#modalContent').inner_text()
 p.locator('#cancelDraft').click();p.locator('#confirmCancelDraft').click();wait(p,'Confirm that no money was transferred.');p.locator('#cancelUnpaid').check();p.locator('#confirmCancelDraft').click();wait(p,'Recent transactions');assert not p.get_by_text('Unresolved payment').count();assert f.count('/api/wallet/topups')==0

def recharge_committed(p,f):
 f.balance=0;f.topup_commit_error=True;login(p,f);open_topup(p);proof(p);p.locator('#manualTopupPay').click();wait(p,'Temporary response failure');p.reload();wait(p,'Unresolved payment');p.locator('#resume').click();wait(p,'Payment proof received; awaiting approval.');assert f.count('/api/wallet/topups')==1;wait(p,'Wallet recharge requests');assert f.balance==0

def recharge_retry(p,f):
 f.balance=0;f.topup_error=True;login(p,f);open_topup(p);proof(p);p.locator('#manualTopupPay').click();wait(p,'Temporary response failure');p.get_by_text('Review existing payment').click();p.locator('#retryManual').click();wait(p,'Recharge by transfer');proof(p);p.locator('#utr').fill('OTHER-REF');p.locator('#manualTopupPay').click();wait(p,'original transfer reference');assert f.count('/api/wallet/topups')==1;p.get_by_text('Review existing payment').click();p.locator('#retryManual').click();proof(p);p.locator('#manualTopupPay').click();wait(p,'Recharge request submitted');assert f.count('/api/wallet/topups')==2
 posts=[x for x in f.calls if x[0]=='/api/wallet/topups' and x[1]=='POST'];assert posts[0][3]==posts[1][3]

def ambiguous(p,f):
 f.balance=0;f.purchase_mode='manual';f.lead_ambiguous=True;login(p,f);lead_buy(p);wait(p,'Temporary response failure');p.get_by_text('Review existing payment').click();p.locator('#manualPay').wait_for();assert f.count('/api/leads/1/purchase')==1

def paid_after_approval(p,f):
 f.balance=0;f.purchase_mode='manual';login(p,f);lead_buy(p);p.locator('#manualPay').wait_for();p.locator('#manualPay').click();proof(p);p.locator('#manualSubmit').click();wait(p,'Proof submitted for manual verification.');p.locator('[data-tab=mine]').click();wait(p,'No purchased leads yet');assert not f.owned
 f.owned=True;f.payment_status='paid';p.locator('[data-tab=mine]').click();wait(p,'Authorized client');assert f.count('/api/leads/1/purchase')==1

def admin(p,f):
 f.user['role']='admin';login(p,f);wait(p,'professional / business accounts only');assert p.locator('#nav').is_hidden()

def degraded(p,f):
 f.degraded=True;login(p,f);wait(p,'Server starting');f.degraded=False;p.locator('#retry').click();wait(p,'Residential construction')

def unavailable(p,f):
 f.online=True;f.offline=False;f.balance=0;login(p,f);p.locator('[data-buy="0"]').click();assert p.locator('#confirm').is_disabled();assert f.count('/api/leads/1/purchase')==0

def session_expiry(p,f):
 login(p,f);f.expire=True;p.locator('[data-tab=wallet]').click();wait(p,'Your session expired');assert p.locator('#nav').is_hidden()


def changed_quote(p,f):
 login(p,f);f.price_changed=True;lead_buy(p);wait(p,'Lead pricing or availability changed');assert f.count('/api/leads/1/purchase')==0

def options_retry(p,f):
 f.fail_options=4;login(p,f);p.locator('[data-tab=wallet]').click();p.locator('#topup').click();p.locator('#retryMethods').wait_for();f.fail_options=0;p.locator('#retryMethods').click();p.locator('#amount').wait_for()

def reconcile_error(p,f):
 f.balance=0;f.purchase_mode='manual';login(p,f);f.fail_history=True;lead_buy(p);wait(p,'Payment status temporarily unavailable');assert p.locator('#manualPay').count()==0;f.fail_history=False;p.locator('#checkPay').click();p.locator('#manualPay').wait_for();assert f.count('/api/leads/1/purchase')==1

if __name__ == "__main__":
 with sync_playwright() as pw:
  kw={'headless':True,'args':['--no-sandbox']}
  if BROWSER:kw['executable_path']=BROWSER
  browser=pw.chromium.launch(**kw)
  for name,fn,w in [('Wallet purchase + CRM + notification + 204 logout',wallet_paid,360),('Manual lead payment with receipt and no premature unlock',manual_lead,390),('Manual wallet recharge and invalid proof rejection',manual_wallet,390),('Manual-only despite gateway configuration + UPI link',manual_only,390),('Recharge draft survives reload and unpaid cancellation',draft_recovery,390),('Committed recharge response loss reconciliation',recharge_committed,390),('Uncommitted recharge retry uses same UTR and idempotency key',recharge_retry,390),('Uncertain lead reservation recovery',ambiguous,390),('Admin approval unlocks paid lead only after approval',paid_after_approval,390),('Nonprofessional role rejection',admin,390),('Backend outage retry',degraded,390),('Online enabled but manual disabled prevents external payment',unavailable,390),('Session expiration',session_expiry,390),('Price changed before reservation',changed_quote,390),('Payment configuration retry',options_retry,390),('Status unavailable prevents proof submission',reconcile_error,390)]:
   scenario(browser,name,fn,w)
  browser.close()
  print('16 regression scenarios passed.')
