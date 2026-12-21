"""In-app authentication and notification controls using isolated fixtures, no production writes."""
import json,os,base64,time
from playwright.sync_api import sync_playwright,expect
from release_e2e import Fixture,BASE,ASSET,BROWSER,PNG,wait,U
class AuthFixture(Fixture):
 def __init__(self):super().__init__();self.signup_count=0;self.proof_count=0;self.fail_proof=False;self.reset_count=0;self.forgot_count=0;self.google_count=0;self.google_role='business';self.google_not_found=False
 def route(self,r):
  path=r.request.url.removeprefix(BASE).split('?')[0]; m=r.request.method
  if not path.startswith('/api/'):return super().route(r)
  data=json.loads(r.request.post_data) if r.request.post_data else {}
  out=None;status=200
  if path=='/api/services':out=[{'id':20,'industry_id':9,'name':'Construction'}]
  elif path=='/api/subservices':out=[{'id':21,'service_id':20,'name':'House building'}]
  elif path=='/api/states':out=[{'id':5,'name':'Telangana'}]
  elif path=='/api/cities':out=[{'id':24,'state_id':5,'name':'Hyderabad'}]
  elif path=='/api/auth/signup':
   self.signup_count+=1;assert data['role']=='business';assert data['services']==[{'industryId':9,'serviceId':20,'subserviceId':21}];assert data['locations']==[{'stateId':5,'cityId':24}];assert len(data['phone'])==10
   self.authed=True;self.user={**U,'email':data['email']};out={'user':self.user};status=201
  elif path=='/api/auth/company-proofs':
   self.proof_count+=1;assert self.authed;assert data['documents'][0]['data'].startswith('data:image/png;base64,')
   if self.fail_proof:self.fail_proof=False;status=503;out={'error':'Document upload temporarily unavailable'}
   else:out={'documents':[{'id':1}]};status=201
  elif path=='/api/auth/forgot-password':self.forgot_count+=1;assert data['email']=='qa@example.invalid';out={'message':'If an account exists for this email, a reset link will be sent. Check your inbox.'}
  elif path=='/api/auth/reset-password':self.reset_count+=1;assert data['token']=='a'*64;assert data['password']=='NewPass123';out={'message':'Password reset'}
  elif path=='/api/notifications/android-device/test':
   assert data=={'deviceId':'00000000-0000-4000-8000-000000000001'};assert self.authed
   out={'accepted':True}
  elif path=='/api/auth/google/config':out={'clientId':'12345-example.apps.googleusercontent.com'}
  elif path=='/api/auth/google':
   self.google_count+=1;assert data['credential']==self.google_credential
   self.authed=True;self.user={**U,'role':self.google_role};out={'user':self.user}
  else:return super().route(r)
  r.fulfill(status=status,content_type='application/json',body=json.dumps(out))
def new(browser):
 context=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
 context.add_init_script("""window.ProPulseNative={owner:null,alerts:false,launchGoogleBrowser:(state,key)=>{window._googleState=state;window._googleKey=key},setSession(id){this.owner=id},clearSession(){this.owner=null},alertStatus(){return this.alerts?'enabled':'disabled'},setAlerts(v){this.alerts=v;window.onAlertStatus(this.alertStatus())}}""")
 p=context.new_page();p.set_default_timeout(6000);f=AuthFixture();p.route(BASE+'/**',f.route);p.goto(ASSET);wait(p,'Welcome back.');return context,p,f
def enter_signup(p):
 p.locator('#createAccount').click();p.locator('#signupForm').wait_for()
 for id,val in {'name':'Registration QA','email':'qa@example.invalid','phone':'9999999999','newPassword':'Test123456','confirmPassword':'Test123456','businessName':'QA business','businessDetails':'Mock company for fixture tests'}.items():p.locator('#'+id).fill(val)
 p.locator('.industry').select_option('9');p.locator('.service').select_option('20');p.locator('.subservice').select_option('21');p.locator('.state').select_option('5');p.locator('.city').select_option('24');p.locator('#companyProof').set_input_files({'name':'proof.png','mimeType':'image/png','buffer':PNG});p.locator('#agree').check()
def signup(p,f):
 enter_signup(p);p.locator('#createProfessional').click();wait(p,'Find leads');assert f.signup_count==1 and f.proof_count==1
def resume(p,f):
 f.fail_proof=True;enter_signup(p);p.locator('#createProfessional').click();wait(p,'Finish account registration');p.reload();wait(p,'Finish account registration');p.locator('#companyProof').set_input_files({'name':'proof.png','mimeType':'image/png','buffer':PNG});p.locator('#proofForm button').click();wait(p,'Find leads');assert f.signup_count==1 and f.proof_count==2
def recovery(p,f):
 p.locator('#forgotPassword').click();wait(p,'Forgot password?');p.locator('#resetEmail').fill('qa@example.invalid');p.locator('#forgotForm button').click();wait(p,'If an account exists');assert f.forgot_count==1
 p.locator('#pasteReset').click();p.locator('#resetLink').fill('https://evil.invalid/reset-password#token='+'a'*64);p.locator('#newPassword').fill('NewPass123');p.locator('#confirmPassword').fill('NewPass123');p.locator('#resetForm button').click();wait(p,'Paste the complete ProPulse');assert f.reset_count==0
 p.locator('#resetLink').fill(BASE+'/reset-password#token='+'a'*64);p.locator('#resetForm button').click();wait(p,'Password updated');assert f.reset_count==1
def wait_js(p,expression):
 for _ in range(100):
  if p.evaluate(expression):return
  time.sleep(.1)
 raise AssertionError("Condition not met: "+expression+"; "+p.locator("body").inner_text())
def browser_handoff(p,f):
 p.locator('#googleLogin').click();wait_js(p,'Boolean(window._googleState&&window._googleKey)')
 state=p.evaluate('window._googleState');key=p.evaluate('window._googleKey')
 def b64(obj):return base64.urlsafe_b64encode(json.dumps(obj).encode()).decode().rstrip('=')
 token=b64({'alg':'RS256'})+'.'+b64({'email':'qa@example.invalid','name':'QA Account','nonce':state})+'.fixture'
 f.google_credential=token
 browser=p.context.new_page()
 from pathlib import Path
 root=Path(__file__).resolve().parents[1]/'backend-integration/frontend/public/android-google'
 if not root.is_dir():root=Path(__file__).resolve().parents[2]/'frontend/public/android-google'
 def route(r):
  path=r.request.url.split('#')[0]
  if path=='https://accounts.google.com/gsi/client':
   r.fulfill(status=200,content_type='application/javascript',body="""window.google={accounts:{id:{initialize(opts){window._callback=opts.callback;window._nonce=opts.nonce},renderButton(el){el.textContent='Mock Google button'}}}};""");return
  if path.endswith('/api/auth/google/config'):
   r.fulfill(status=200,json={'clientId':'12345-example.apps.googleusercontent.com'});return
  fn=root/path.rsplit('/',1)[-1]
  if fn.is_file():r.fulfill(status=200,body=fn.read_bytes(),content_type={'.html':'text/html','.css':'text/css','.js':'application/javascript'}[fn.suffix]);return
  r.abort()
 browser.route('**/*',route)
 browser.goto(BASE+'/android-google/index.html#state='+state+'&key='+key)
 wait_js(browser,'typeof window._callback==="function"')
 assert browser.evaluate('window._nonce')==state
 browser.evaluate('token=>window._callback({credential:token})',token)
 browser.locator('#returnApp').wait_for()
 link=browser.locator('#returnApp').get_attribute('href')
 assert token not in link and link.startswith(BASE+'/android-google/return.html#')
 assert browser.url==BASE+'/android-google/index.html'
 browser.close()
 return link.split('#')[1]
def google(p,f):
 envelope=browser_handoff(p,f)
 parts=envelope.split('.')
 p.evaluate('(envelope)=>window.onGoogleReturn(envelope)','0'*64+'.'+'.'.join(parts[1:]))
 assert f.google_count==0
 p.evaluate('(envelope)=>window.onGoogleReturn(envelope)',envelope);wait(p,'Find leads');assert f.google_count==1
 p.evaluate('(envelope)=>window.onGoogleReturn(envelope)',envelope);assert f.google_count==1
def google_admin(p,f):
 f.google_role='admin';envelope=browser_handoff(p,f);p.evaluate('(envelope)=>window.onGoogleReturn(envelope)',envelope);wait(p,'professional / business accounts only');assert p.locator('#nav').is_hidden()
def google_tamper(p,f):
 envelope=browser_handoff(p,f);parts=envelope.split('.');parts[3]=('A' if parts[3][0]!='A' else 'B')+parts[3][1:]
 p.evaluate('(envelope)=>window.onGoogleReturn(envelope)','.'.join(parts));wait(p,'Google sign-in could not be verified');assert f.google_count==0
def google_paste(p,f):
 envelope=browser_handoff(p,f);p.locator('#googleReturnLink').fill('https://evil.invalid/android-google/return.html#'+envelope);p.locator('#googleFinish').click();wait(p,'Paste the complete ProPulse');assert f.google_count==0
 p.locator('#googleReturnLink').fill(BASE+'/android-google/return.html#'+envelope);p.locator('#googleFinish').click();wait(p,'Find leads');assert f.google_count==1
def google_cancel(p,f):
 envelope=browser_handoff(p,f);p.locator('#googleCancel').click();p.evaluate('(envelope)=>window.onGoogleReturn(envelope)',envelope);assert f.google_count==0;assert p.locator('#googleLogin').is_enabled()
def push_ui(p,f):
 p.evaluate('''()=>{Object.assign(window.ProPulseNative,{deliveryStatus(){return this.mode},mode:"server",alertDeviceId(){return "00000000-0000-4000-8000-000000000001"}})}''')
 p.locator('#email').fill('qa@example.invalid');p.locator('#password').fill('Test123456');p.locator('#login button[type=submit]').click();wait(p,'Find leads')
 p.locator('#deviceAlertsToggle').click();wait(p,'Using periodic checks');assert p.locator('#deviceTest').is_hidden()
 p.evaluate('window.ProPulseNative.mode="registered"');wait(p,'registered for Firebase alerts')
 p.locator('#deviceTest').click();wait(p,'Firebase accepted the test')
 p.locator('#deviceAlertsToggle').click();wait(p,'Device alerts are off.');assert p.locator('#deviceTest').is_hidden()
def alerts(p,f):
 p.locator('#email').fill('qa@example.invalid');p.locator('#password').fill('Test123456');p.locator('#login button[type=submit]').click();wait(p,'Find leads');p.locator('#deviceAlertsToggle').click();wait(p,'Device alerts enabled')
 p.locator('[data-tab=notifications]').click();p.locator('#deviceAlertsToggle').click();wait(p,'Device alerts are off.')
 p.locator('[data-tab=profile]').click();p.locator('#logout').click();wait(p,'Welcome back.');assert p.evaluate("window.ProPulseNative.owner") is None
with sync_playwright() as pw:
 browser=pw.chromium.launch(headless=True,args=['--no-sandbox'],**({'executable_path':BROWSER} if BROWSER else {}))
 for name,fn in [('In-app professional signup and company proof',signup),('Signup proof retry after app restart',resume),('In-app forgot and reset password; reject foreign links',recovery),('Encrypted browser Google return and one-use state',google),('Google nonprofessional role rejection',google_admin),('Modified encrypted credential rejected',google_tamper),('Encrypted return link manual fallback and origin check',google_paste),('Cancelled attempt cannot sign in',google_cancel),('Native alert opt-in, opt-out and logout (mock bridge)',alerts),('Fallback, registration, self-test and disable',push_ui)]:
  c,p,f=new(browser)
  errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
  try:fn(p,f);assert not errors,errors;print('PASS',name,flush=True)
  finally:c.close()
 browser.close()
 print('10 authentication and alert UI tests passed.')
