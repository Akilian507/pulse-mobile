# Pulse Mobile App

Pulse is a mobile-first PWA packaged with Capacitor for Android and iOS.

## What is included
- `android/` - native Android project
- `ios/` - native iOS project
- `www/` - built web assets used by the native apps and GitHub Pages
- `server.mjs` - local browser preview server
- `.github/workflows/build-mobile.yml` - GitHub Actions build for APK and unsigned IPA
- `.github/workflows/deploy-pages.yml` - GitHub Actions deployment for the offline-capable PWA

## Local browser preview

```bash
npm install
npm start
```

Open `http://127.0.0.1:8080/`.

## Build web assets

```bash
npm run build
```

## Sync native projects

```bash
npx cap sync android
npx cap sync ios
```

## GitHub setup

Create an empty GitHub repository, then push this folder to `main`:

```bash
git init
git add .
git commit -m "Pulse mobile app"
git branch -M main
git remote add origin https://github.com/USERNAME/REPOSITORY.git
git push -u origin main
```

Then:

1. Open the repository on GitHub.
2. Go to **Settings -> Pages -> Build and deployment**.
3. Set **Source** to **GitHub Actions**.
4. Open **Actions -> Deploy PWA to GitHub Pages -> Run workflow**.
5. After deployment, open the HTTPS Pages URL on iPhone in Safari.
6. Tap **Share -> Add to Home Screen**.
7. Open the installed Pulse icon once while online so the service worker caches it.
8. The installed PWA then opens without WiFi and stores data/music locally on the device.

The local `http://192.168.x.x:8080/` URL is preview-only: iPhone service workers require HTTPS, so it cannot cache the app for offline use. Use the GitHub Pages HTTPS URL for offline PWA installs.

## GitHub mobile builds

Open **Actions -> Build mobile apps -> Run workflow**.

Download one of these artifacts after the workflow finishes:

- `pulse-android-debug-apk` for Android
- `pulse-ios-unsigned-ipa` for iPhone sideloading

GitHub Actions can build the unsigned IPA, but it cannot legally sign or install it on your iPhone without your Apple credentials. Sign/install it locally with Sideloadly or AltStore:

1. Install Sideloadly on Windows.
2. Connect the iPhone with USB.
3. Select the downloaded `Pulse-unsigned.ipa`.
4. Sign with your Apple ID and install.
5. On iPhone, go to **Settings -> General -> VPN & Device Management** and trust your Apple ID certificate.
6. Re-sign/reinstall before the free 7-day signing period expires.

## Android build

With Android SDK/JDK configured:

```bash
cd android
./gradlew assembleDebug
```

APK output: `android/app/build/outputs/apk/debug/`.

## iOS notes

iOS usage descriptions for location, motion, microphone, speech recognition, and Bluetooth are already in `ios/App/App/Info.plist`.

## iPhone music reality

iOS does not let Safari/PWA apps read or control Spotify/Apple Music "now playing" metadata/tracks. Start music in your iPhone music app; use Control Center/lock screen controls while Pulse is open. Pulse can control only audio files imported into its own library.

True background step counting and reading/control of other apps' music require native iOS integrations that are not implemented in this Capacitor web build.
