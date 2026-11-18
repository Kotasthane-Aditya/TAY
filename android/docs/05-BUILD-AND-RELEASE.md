# 05 · Build, run and release

## Requirements
JDK 17+ (built with 21) · Android SDK with **platform 37** (compileSdk) and build-tools 36 · an internet connection for the first Gradle sync.
Gradle 9.9.1 is downloaded by the wrapper. `local.properties` (git-ignored) must contain `sdk.dir=…`.

## Environments (flavors)
| Flavor | applicationId | API | Notes |
|---|---|---|---|
| `dev` | `in.co.tay.app.dev` | `http://10.0.2.2:3000/api/v1/` | cleartext allowed **only** for 10.0.2.2/localhost/127.0.0.1 (dev-only `network_security_config`). Developer tools visible. |
| `staging` | `in.co.tay.app.staging` | `tay.stagingApiUrl` (default is a placeholder host) | HTTPS only. **Set your real staging URL** in `gradle.properties` or `-Ptay.stagingApiUrl=…`. |
| `prod` | `in.co.tay.app` | `https://tay.co.in/api/v1/` (same origin as the web app, as in `deploy/nginx/tay-single-server.conf`) | HTTPS only. |

On a physical device against a dev API on your machine: `-Ptay.devApiUrl=http://<your-LAN-ip>:3000/api/v1/` **and** add that host to
`app/src/dev/res/xml/network_security_config.xml` (cleartext is deliberately limited to loopback).

## Common commands
```
./gradlew :app:assembleDevDebug                  # debug APK  → app/build/outputs/apk/dev/debug/
./gradlew :app:testDevDebugUnitTest              # unit tests
./gradlew :app:connectedDevDebugAndroidTest      # UI tests (emulator/device + seeded dev API running)
./gradlew :app:lintDevDebug :app:lintProdRelease
./gradlew :app:assembleProdRelease               # release APK
./gradlew :app:bundleProdRelease                 # release AAB (upload this to Google Play)
```
Pre-built artifacts from the last run are in `dist/` with `SHA256SUMS.txt`.

## ⚠ Signing: the files in `dist/` are NOT Play-ready
`dist/*-LOCAL-TEST-KEY.*` were signed with a throw-away key generated for verification (`keystore/local-test-release.jks`, git-ignored).
Do not publish them. Create your own upload key and keep it out of the repo:
```
keytool -genkeypair -v -keystore ~/keys/tay-upload.jks -alias tay-upload -keyalg RSA -keysize 4096 -validity 9125
```
Create `android/keystore.properties` (git-ignored; `*.jks` and `keystore.properties` are in `.gitignore`):
```
storeFile=/absolute/path/to/tay-upload.jks
storePassword=…
keyAlias=tay-upload
keyPassword=…
```
Then `./gradlew :app:bundleProdRelease` signs the bundle. Enrol in **Play App Signing** so Google holds the app-signing key and you keep only the
upload key. Back the upload key up in a password manager/secret store; never commit it. Bump `versionCode`/`versionName` in `app/build.gradle.kts` per release.

## Release checklist
1. `versionCode` / `versionName` bumped. 2. Prod API URL correct. 3. `./gradlew :app:testDevDebugUnitTest :app:lintProdRelease` green.
4. Install the release APK on a physical device and smoke-test: login, task create offline→online, voice capture (microphone), a file upload, notifications permission.
5. Upload the AAB to an internal testing track first.
6. **Verified app links** (optional but recommended): host `https://tay.co.in/.well-known/assetlinks.json` with the *Play App Signing* certificate SHA-256:
```json
[{ "relation": ["delegate_permission/common.handle_all_urls"],
   "target": { "namespace": "android_app", "package_name": "in.co.tay.app",
               "sha256_cert_fingerprints": ["<SHA-256 of the app signing certificate>"] } }]
```
Until then `tay://join/<token>` and the in-app "Paste join link" field work, and https join links open in the browser.
7. Play Console data-safety form: collects name, email, phone, date of birth, task content, audio is processed on-device by the system recogniser and only
   its text is sent to your server (which may forward task text to Google Gemini when configured).

## Operations notes
- Minified builds keep readable stack traces (`SourceFile`/`LineNumberTable`); upload `app/build/outputs/mapping/prodRelease/mapping.txt` to Play for de-obfuscation.
- The app stores nothing sensitive outside the Keystore-encrypted DataStore; uninstalling removes all local data. Cloud backup is disabled on purpose.
