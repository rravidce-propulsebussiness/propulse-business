"""Mobile login integration with public website JS and simulated API and Android credentials."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import os,re,tempfile,subprocess
root=Path(__file__).resolve().parents[1]
cache=tempfile.TemporaryDirectory()
assets=Path(cache.name)
def download(path):
 assert re.fullmatch(r'/assets/[a-zA-Z0-9_.-]+[.]js',path) or path=='/'
 return subprocess.check_output(['curl','--max-time','30','-fsS','https://propulsetechnologies.online'+path]).decode()
html=download('/')
from urllib.parse import urlparse
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROME_PATH'],args=['--no-sandbox'])
 for role,dest in [('admin','/admin'),('lead_partner','/lead-partner'),('business','/leads')]:
  for mode in ['google','email']:
   p=b.new_page(viewport={'width':390,'height':840})
   p.on('pageerror',lambda e:print(str(e)[:100]))
   p.add_init_script('window.ProPulseAndroid={postMessage(s){const d=JSON.parse(s);if(d.action==="google")window.pick=d;}};'+(root/'app/src/main/nativeAssets/native.js').read_text())
   def handle(r):
    path=urlparse(r.request.url).path
    if path=='/login':return r.fulfill(content_type='text/html',body=html)
    if path.endswith('.js'):
     f=assets/Path(path).name
     if not f.exists():f.write_text(download(path))
     return r.fulfill(path=f)
    if path.endswith('.css'):return r.fulfill(content_type='text/css',body=' ')
    if path.endswith('/auth/google/config'):return r.fulfill(json={'clientId':'123-example.apps.googleusercontent.com'})
    if path in ['/api/auth/google','/api/auth/login']:return r.fulfill(json={'user':{'id':12,'role':role,'name':'Demo','email':'demo@example.org'}})
    return r.fulfill(json={'authenticated':False})
   p.route('**/*',handle)
   p.goto('https://propulsetechnologies.online/login')
   try:
    p.wait_for_selector('.google-button-wrap button',timeout=60000)
    if mode=='google':
     p.click('.google-button-wrap button',timeout=1500)
     p.evaluate('''()=>ProPulseAndroid.onmessage({data:JSON.stringify({state:pick.state,token:'a.'+btoa(JSON.stringify({nonce:pick.state}))+'.b'})})''')
    else:
     p.fill('input[type=email]','demo@example.org',timeout=1200);p.fill('input[type=password]','Testing123',timeout=1200);p.press('input[type=password]','Enter')
    p.wait_for_url('**'+dest,timeout=15000);print('PASS',role,mode,p.url,flush=True)
   except:
    print(p.url);raise
   p.close()
