# ProPulse Professionals Android 6.1 — Firebase integration draft

Professional-only Android lead marketplace using the existing production ProPulse API, existing marketplace accounts, and manual UPI/bank transfer/wallet payments. The package remains `online.propulsetechnologies.professionals`; sign releases with the same dedicated release key. No signing key, password, server credentials, or Firebase API config belong in this repository.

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

- Run `python tests/release_e2e.py` and `python tests/auth_e2e.py` with Playwright and optionally CHROME_PATH. Google and Android controls are simulated. The checks do not create live transactions.
- Compile ArrivalHistory.java and tests/ArrivalHistoryTest.java together and run online.propulsetechnologies.professionals.ArrivalHistoryTest with Java assertions enabled.
- Run `node backend/scripts/check-android-push.js` and `node backend/scripts/check-android-scheduler.js` from the repo root. Database and FCM responses are simulated.
- Live Firebase delivery, native Google sign-in, company proof and a controlled manual approval require a deployed backend and handset verification. No automatic deployment is included.
