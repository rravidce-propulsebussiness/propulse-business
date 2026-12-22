"""Stage a previously signed, separately QA-approved direct release locally. Never upload."""
import argparse
import hashlib
import json
import pathlib
import re
import shutil
import subprocess

def inspect(path, fingerprint):
    signatures = subprocess.check_output(
        ['apksigner', 'verify', '--verbose', '--print-certs', str(path)], text=True)
    actual = re.findall(r'^Signer #\d+ certificate SHA-256 digest: ([0-9a-f]+)$', signatures, re.M)
    if actual != [fingerprint] or not re.search(r'Verified using v[23] scheme .*: true', signatures):
        raise SystemExit('Production signing certificate or signature mismatch')
    info = subprocess.check_output(['aapt', 'dump', 'badging', str(path)], text=True)
    match = re.search(r"^package: name='online\.propulsetechnologies\.professionals' versionCode='(\d+)' versionName='([0-9.]+)'", info, re.M)
    if not match or 'application-debuggable' in info:
        raise SystemExit('Wrong package or debug build')
    return int(match[1]), match[2]

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('previous', type=pathlib.Path)
    parser.add_argument('candidate', type=pathlib.Path)
    parser.add_argument('staging', type=pathlib.Path)
    parser.add_argument('--production-sha256', required=True)
    args = parser.parse_args()
    cert = args.production_sha256.replace(':','').lower()
    if not re.fullmatch('[a-f0-9]{64}', cert):
        raise SystemExit('Supply the independently trusted production signing certificate fingerprint')
    previous, _ = inspect(args.previous, cert)
    current, version = inspect(args.candidate, cert)
    if current <= previous:
        raise SystemExit('Version code must increase')
    args.staging.mkdir(exist_ok=False)
    staged = args.staging / f'{current}.apk'
    shutil.copyfile(args.candidate, staged)
    if inspect(staged, cert) != (current, version):
        raise SystemExit('Staged file mismatch')
    metadata = dict(versionCode=current, versionName=version, sha256=hashlib.sha256(staged.read_bytes()).hexdigest())
    (args.staging / 'latest.json').write_text(json.dumps(metadata)+'\n', encoding='utf-8')
