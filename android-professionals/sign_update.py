"""Sign a Professionals update with the permanent 7.0.3+ key. Never regenerate it."""
import argparse
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile
from verify_release import SIGNER_SHA256, inspect

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('previous', type=Path)
    parser.add_argument('unsigned', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--keystore', required=True, type=Path)
    parser.add_argument('--alias', default='professionals')
    args = parser.parse_args()
    previous, _ = inspect(args.previous)
    if args.output.exists():
        raise SystemExit('Output already exists')
    if not os.environ.get('PROPULSE_SIGNING_PASSWORD'):
        raise SystemExit('Supply PROPULSE_SIGNING_PASSWORD through a secret manager')
    cert = subprocess.check_output([
        'keytool','-exportcert','-keystore',str(args.keystore),'-alias',args.alias,
        '-storepass:env','PROPULSE_SIGNING_PASSWORD'])
    if hashlib.sha256(cert).hexdigest() != SIGNER_SHA256:
        raise SystemExit('Wrong key. Signing cancelled.')
    with tempfile.TemporaryDirectory(dir=args.output.parent) as tmp:
        candidate = Path(tmp) / 'candidate.apk'
        subprocess.run(['apksigner','sign','--ks',str(args.keystore),'--ks-key-alias',args.alias,
                        '--ks-pass','env:PROPULSE_SIGNING_PASSWORD','--v4-signing-enabled','false',
                        '--out',str(candidate),str(args.unsigned)], check=True)
        code, version = inspect(candidate)
        if code <= previous:
            raise SystemExit('Version code must increase')
        subprocess.run(['zipalign','-c','-P','16','4',str(candidate)],check=True)
        os.link(candidate,args.output)
        print(f'Verified Professionals {version} ({code}) with the permanent 7.0.3+ signer')

if __name__ == '__main__':
    main()
