# Professionals signing for 7.0.2 and later

The published 12.apk uses the public certificate in ProPulse-7.0.2-public.pem.

- SHA-256 `81e904bec1da6c8c3dee66ab8090269c3faf422d5422a5893d7586a50e0d4429`
- SHA-1 `FC:3F:79:A6:E3:03:36:97:A0:F6:05:4C:D3:9B:55:C5:FA:00:F7:9C`
- Package `online.propulsetechnologies.professionals`

The two existing encrypted PKCS12 files and their companion certificate and SHA256SUMS belong to a separate proposed reinstall identity (59165993…). Retain them for archival recovery only. Neither copy can update 7.0.2. The public certificate cannot sign APKs.

Keep the recovered original private keystore and its password in secure storage outside Git. Use the recovered alias and inject PROPULSE_SIGNING_PASSWORD from a secret manager. With JDK 17 and Android Build Tools 35 on PATH, run from android-professionals in a trusted local checkout.

```sh
python3 tests/signing_identity.py
python3 sign_update.py ../frontend/public/android-releases/12.apk \
  app/build/outputs/apk/connected/release/app-connected-release-unsigned.apk \
  "$OUTPUT/13.apk" --keystore "$KEYSTORE" --alias "$ALIAS"
```

Use an existing private output directory outside the checkout. Check an in-place install with test data and verify Google login, notifications and draft retention. After approval, run verify_release.py with the previous APK, candidate APK, a new staging directory, --keystore and --alias. It prompts for the password. For subsequent releases use the latest verified APK as the baseline and increase versionCode. Never change the certificate pin to work around a signing error.
