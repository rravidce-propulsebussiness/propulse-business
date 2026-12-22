# ProPulse Professionals permanent signing backup

This directory keeps the owner's explicitly requested encrypted signing backup. Reuse this existing key for every release from the new identity. Never run a key-generation command to replace it, and never commit the recovery password or an unencrypted private key.

## Identity

| Field | Expected value |
| --- | --- |
| Android package | `online.propulsetechnologies.professionals` |
| PKCS12 key alias | `professionals` |
| First release with this permanent identity | `7.0.3`, version code `13` |
| Certificate SHA-1 | `14:5F:08:DD:5E:23:15:B3:19:65:81:22:6E:D1:33:6E:60:57:18:08` |
| Certificate SHA-256 | `59:16:59:93:24:72:58:4A:A4:6D:DD:20:2E:D5:91:07:8F:D8:90:FE:A2:7D:34:4C:01:B1:B8:1B:25:09:97:93` |
| Signing-script SHA-256 pin | `591659932472584aa46ddd202ed591078fd890fea27d344c01b1b81b25099793` |

This is a different signing identity from earlier installations, including 7.0.2. Those installations require the agreed one-time uninstall and reinstall; their updater and Android must reject an incompatible signer. Uninstallation removes app-local drafts and offline data. After the reinstall, future same-key releases must have a higher version code than every previously distributed release.

Storing the backup does not publish an APK, change the live update feed, or configure Google OAuth. While the migration is pending, `main` may still contain the earlier release's signing pin and runtime descriptions. Use the reviewed `release/professionals-7.0.3-permanent-key` source, or its merged successor, when signing with this identity. A mismatched pin is a reason to stop and select the correct reviewed source, not to remove the check.

## Files and separate recovery credentials

| File | Purpose |
| --- | --- |
| `ProPulse-Professionals-Release.p12` | Encrypted primary PKCS12 signing key |
| `ProPulse-Professionals-Signing-Backup-2026-12-22.p12` | Encrypted backup of the same permanent identity |
| `ProPulse-Professionals-Release-Certificate.pem` | Public certificate only; cannot sign an APK |
| `SHA256SUMS` | Byte checksums for the committed backup files |

Retrieve the corresponding password from protected secret storage or the separately saved `ProPulse-Release-Recovery.txt`. That recovery file stays outside Git. Do not copy its contents into this guide, commits, build logs, command-line password arguments, or APK assets. Keep the separate saved copy of the encrypted key as an additional backup.

The parent `.gitignore` allows only the exact encrypted backup filenames and public documentation listed here. Every other file in this directory, including recovery/password files and plaintext keys, remains ignored. The directory is outside both the Android asset inputs and the website's public files.

## Restore and verify

Use JDK 17 and Android Build Tools 35 with `keytool`, `apksigner`, `aapt`, and `zipalign` on `PATH`. From the repository root, verify the encrypted files against the committed manifest:

```bash
(
  cd android-professionals/signing
  sha256sum --check SHA256SUMS
)

keytool -printcert \
  -file android-professionals/signing/ProPulse-Professionals-Release-Certificate.pem
```

Check that the public certificate fingerprints match the table above. Copy the selected encrypted PKCS12 into an owner-only local signing directory outside the checkout, preserving the backup in Git. Replace the example `/secure/` paths below with that protected directory and the actual release files.

Inject the selected PKCS12 password into `PROPULSE_SIGNING_PASSWORD` from protected secret storage without echoing it or writing it into a script. Then verify the alias and certificate inside the encrypted keystore:

```bash
keytool -list -v -storetype PKCS12 \
  -keystore /secure/signing/ProPulse-Professionals-Release.p12 \
  -alias professionals \
  -storepass:env PROPULSE_SIGNING_PASSWORD
```

Both fingerprints must match the expected permanent identity. If restoring the dated backup instead, use its filename and corresponding password, and perform the same verification. Stop if a checksum, alias, or certificate differs. Do not generate another key or weaken the release checks.

## Sign subsequent releases

Use a previous APK already signed with this permanent identity, beginning with 7.0.3/code 13. Increase the build's version code, update its version name and displayed app version, build an unsigned release, and sign it with the saved key. The output path must not already exist.

From the repository root, with `PROPULSE_SIGNING_PASSWORD` supplied securely:

```bash
python3 android-professionals/sign_update.py \
  /secure/releases/ProPulse-Professionals-7.0.3-Release.apk \
  /secure/build/app-connected-release-unsigned.apk \
  /secure/releases/ProPulse-Professionals-next.apk \
  --keystore /secure/signing/ProPulse-Professionals-Release.p12 \
  --alias professionals
```

The signing tool checks the previous APK, verifies the selected key against the permanent certificate pin, signs the candidate, verifies its package and release signatures, requires an increasing version code, and checks ZIP alignment. Use the actual most recent same-key APK as `previous` for each later release.

After release validation, create the numbered APK and signed update descriptor in a new private staging directory:

```bash
python3 android-professionals/verify_release.py \
  /secure/releases/ProPulse-Professionals-7.0.3-Release.apk \
  /secure/releases/ProPulse-Professionals-next.apk \
  /secure/staging/next-release \
  --keystore /secure/signing/ProPulse-Professionals-Release.p12 \
  --alias professionals
```

The descriptor tool requests the PKCS12 password through a non-echoing prompt. Obtain it from the same protected source; do not place it in a command argument. Clear `PROPULSE_SIGNING_PASSWORD` from the shell when signing is complete.

Publish only the verified numbered APK and signed `latest.json` under `frontend/public/android-releases/` as part of the approved release. Make the immutable numbered APK available before replacing `latest.json`. The Hostinger build copies those public release files into its deployed frontend bundle. Keep these encrypted backup files, recovery credentials, and private signing inputs out of that public directory and out of APK assets.
