# ProPulse Professionals Android 7.0 development build

This branch is pending release validation. Run `npm ci` in ../frontend before the Gradle build. The bundleReact task compiles the same React routes into generated APK assets. It does not replace website dist. Android System WebView 110 or newer is required. LocalSite maps top-level routes to the packaged index under the canonical HTTPS origin. API calls and protected media still need the server. The production website and SEO build remain independent.

## Offline policy

The vault encrypts each record with Android Keystore AES-GCM. SQLite retains lookup hashes, sizes, expiry times and pin status in clear text. A 32 MiB logical quota covers payloads. A 15-minute authenticated lease limits access to private snapshots. Business and lead partner accounts have separate namespaces. Admin and investment permission checks require connectivity. Treat the Android app as an untrusted client for all server decisions.

Only previously loaded eligible views are available offline. A new installation needs an online login. Catalogs use a short local fast path. Server data wins for live marketplace availability and account balances. The app never queues purchases, proofs, approvals or payments. After an ambiguous response check the server ledger before resubmitting. Search filters, profile text drafts, offline partner CSV drafts and read receipts survive logout in quarantine until the same account signs in. Profile edits compare the saved base at restore time. Publication and CSV imports always require an explicit online action. Unsent data cannot survive uninstallation.

Notification sync is optional. It uses a per-account feed, tombstones, ordered cursor commits and retry. A network-constrained Android job retries idempotent read receipts during the lease independently of the lead alert job. A rejected owner header stops cross-account replay. The lead worker drains 40 candidates per device at a time and checks the current marketplace before sending. Delivery is at least once and Android deduplicates lead IDs. No assertion of physical delivery follows from sender acceptance.

Private document handling covers same-origin /uploads PDF, PNG, WebP and JPEG links and generated CSV downloads up to 1 MB for the two offline roles. Viewer grants use app-private temporary files with five-minute cleanup and purge on restart or logout. Recipients can retain a copy. Video and large resumable transfers, complete record synchronization, robust multi-device conflict handling, offline public form drafts, accessible local record search and end-to-end financial recovery remain incomplete.

## Release and rollback

Apply 20261222_mobile_delivery.sql in staging before upgrading the worker and API. Verify RLS, role-specific access, trigger contention, recovery and retention under representative load. Roll back application and worker together while leaving additive schema in place. Do not reset device cursors. Keep signed release files separate from Vite dist.

The direct updater checks /android-releases/latest.json on the production host. It accepts only a higher version code and a matching hash, package, version name and installed signer. Android performs final installation confirmation. Keep this installer permission out of Play builds. With SDK build tools on PATH, run `python verify_release.py previous.apk candidate.apk staging --production-sha256 TRUSTED_CERT_DIGEST` after signing and independent device approval. Publish the immutable numbered APK over HTTPS before atomically replacing latest.json. No redirects. Withdraw the metadata to pause distribution. Ship a corrected build with a higher version code for rollback. Never distribute an unsigned build or a replacement key.

Before launch verify the actual production signer, upgrade path from installed variants, Android Keystore behavior, logout isolation, native identity, live push delivery, reboot, file grants, interrupted payment recovery and physical-device performance. No production release is approved by these instructions.

## Google sign-in

Android Credential Manager opens Google's account picker directly. Configure an Android OAuth client for online.propulsetechnologies.professionals and the installed signing certificate SHA-1 in the same Google Cloud project as the web client returned by /api/auth/google/config. Register the Play signing certificate too if Play distributes the app. Keep GOOGLE_CLIENT_ID set to the web client ID.

The app checks a one-use nonce and posts the ID token to /api/auth/google for server verification. New users continue through /api/auth/signup. Cancellation stays on the login screen. Google login requires no browser callback. Password reset still uses verified App Links.

## New lead alerts

Build the connected variant with JDK 17, Gradle 8.9, Android SDK and Build Tools 35 using `gradle :app:assembleConnectedRelease`. The basic variant only checks the marketplace periodically. Sign the resulting APK outside Git using the existing Professionals release key. The connected variant uses Firebase Messaging 24.1.0, with auto-init off until the professional opts in.

1. Use the existing Firebase project `propulse-business-os`, sender 425444502827, app `1:425444502827:android:46d559389bf8ae4674696e`. The package and release SHA certificates are registered. Business OS remains separate.
2. Set `PROPULSE_ANDROID_FIREBASE_API_KEY` on the API server to the public Android SDK key for this package. Alternatively, before building, run `python configure_firebase.py <path-to-google-services.json>` with the Professionals Android configuration. The authenticated /api/notifications/android-device/config route returns only the public key, current user ID and sender configuration flag. The phone pins the project, sender and application IDs and restores the SDK options on cold start.
3. Set the server-only secret `PROPULSE_ANDROID_FCM_SERVICE_ACCOUNT_JSON` on the API and scheduler processes using a scoped FCM sender for this project. Keep the service-account credential out of Android resources, Git and logs. Enable the Cloud Messaging API and apply the android_push_devices migration with the normal migration runner. The backend DB user must be permitted to use this RLS-protected table. Restart the backend and the notification worker.
4. The notification scheduler scans for new available leads every 10 seconds by default (`PROPULSE_ANDROID_PUSH_INTERVAL_MS`, 5–60 seconds). A lease limits the scan to one worker. Up to 40 eligible devices per cycle use matching marketplace service, location and purchase filters. The most recent 50 leads are checked per device. High-volume bursts and Android power/network restrictions can delay or limit alerts. No customer names, phone numbers, address or payment data are sent to FCM.
5. On a signed Android phone with Google Play services, sign in, open Alerts and enable notifications. Verify the registration status. Send a test alert to this phone and confirm it arrives. A successful response means FCM accepted the request. Actual delivery needs confirmation on the device. Test new matching and unrelated enquiries, foreground/background, app swiped away, tap-to-open, token rotation, reboot, opt-out, and sign-out. A force-stopped app may need to be opened again. Scheduled checks remain available when push is unavailable.

## Tests

Run `CHROME_PATH=/path/to/chromium python tests/local_web.py` with Python Playwright after the Gradle build. This uses the packaged UI and a simulated vault, Google account chooser and API. Run `node scripts/check-mobile-feed.js` from backend on an isolated loopback test database after migrations and seed-release-e2e.js with NODE_ENV=test. The check rolls back its transaction and mocks outbound Firebase. Existing 6.x harnesses that use hosted scripts or obsolete assets do not verify this build.
