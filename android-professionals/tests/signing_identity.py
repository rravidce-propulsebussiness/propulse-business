"""Check the published signer and its original signed update without a private key."""
import base64
import hashlib
import json
from pathlib import Path
import ssl
import subprocess
import sys
import tempfile

android = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(android))
from verify_release import SIGNER_SHA256, inspect

public = android.parent / 'frontend/public'
cert = android / 'signing/ProPulse-7.0.2-public.pem'
der = ssl.PEM_cert_to_DER_cert(cert.read_text())
if hashlib.sha256(der).hexdigest() != SIGNER_SHA256:
    sys.exit('Incorrect public certificate')
links = json.loads((public / '.well-known/assetlinks.json').read_text())
package = 'online.propulsetechnologies.professionals'
if not any(entry['target'].get('package_name') == package and
           bytes.fromhex(SIGNER_SHA256).hex(':').upper() in entry['target']['sha256_cert_fingerprints']
           for entry in links):
    sys.exit('Missing App Links certificate')
feed = public / 'android-releases'
apk = feed / '12.apk'
if inspect(apk) != (12, '7.0.2'):
    sys.exit('Unexpected 7.0.2 baseline')
manifest = json.loads((feed / 'latest.json').read_text())
code = manifest['versionCode']
current = feed / f'{code}.apk'
version = manifest['versionName']
if code < 12 or inspect(current) != (code, version):
    sys.exit('Feed version mismatch')
digest = hashlib.sha256(current.read_bytes()).hexdigest()
if digest != manifest['sha256']:
    sys.exit('Feed digest mismatch')
with tempfile.TemporaryDirectory() as tmp:
    key = Path(tmp) / 'public.pem'
    sig = Path(tmp) / 'signature.bin'
    key.write_bytes(subprocess.check_output(['openssl','x509','-in',cert,'-pubkey','-noout']))
    sig.write_bytes(base64.b64decode(manifest['signature'], validate=True))
    payload = f'ProPulse-update-v1\n{package}\n{code}\n{version}\n{digest}'
    subprocess.run(['openssl','dgst','-sha256','-verify',key,'-signature',sig],
                   input=payload.encode(), check=True)
print('Verified 7.0.2 signer, App Links and signed update feed')
