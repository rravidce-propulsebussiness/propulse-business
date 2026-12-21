"""Convert the project's downloaded public Android config to Firebase runtime resources. Never use server credentials here."""
import json,sys,xml.etree.ElementTree as ET
from pathlib import Path
if len(sys.argv)!=2:raise SystemExit('Usage: python configure_firebase.py path/to/google-services.json')
d=json.loads(Path(sys.argv[1]).read_text())
project=d['project_info']
assert project['project_id']=='propulse-business-os' and project['project_number']=='425444502827','Wrong Firebase project'
client=next(c for c in d['client'] if c['client_info']['android_client_info']['package_name']=='online.propulsetechnologies.professionals')
assert client['client_info']['mobilesdk_app_id']=='1:425444502827:android:46d559389bf8ae4674696e','Wrong Firebase app'
values={'google_app_id':client['client_info']['mobilesdk_app_id'],'gcm_defaultSenderId':project['project_number'],'google_api_key':client['api_key'][0]['current_key'],'project_id':project['project_id']}
r=ET.Element('resources')
for k,v in values.items():ET.SubElement(r,'string',name=k,translatable='false').text=v
p=Path(__file__).parent/'app/src/connected/res/values/firebase_config.xml';p.parent.mkdir(parents=True,exist_ok=True);ET.ElementTree(r).write(p,encoding='utf-8',xml_declaration=True)
print('Configured Firebase Android resources for Professionals.')
