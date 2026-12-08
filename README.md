# Memos

An Android client for a self-hosted [Memos](https://github.com/usememos/memos) server, built for the 26.11 API. You and anyone else with an account sign in on the device. The app is not tied to one person, and it does not ship with a token.

The interface is a Capacitor shell around a Vite + React app: a shared feed, a month and week calendar, your own memos, and settings. The tab bar is a spring-driven glass pill. Credentials stay in the Android Keystore or the iOS Keychain, never in localStorage.

## Sign in

1. Install the APK from the latest release (Android), add the SideStore source below (iOS), or run the web UI locally.
2. Type your server's address, for example `https://memos.example.com`. Only `https://` origins are accepted.
3. Sign in with a username and password, or paste a personal access token from Memos settings.
4. A password sign-in exchanges the short-lived access token for a personal access token named "Memos Android" and stores that token. The password is not kept. Signing out deletes that token on the server. A token you pasted yourself is removed from the device only.
5. Settings can switch accounts, add another, or sign out. There is no registration screen.

## What you can do

- Read every memo the account is allowed to see: your own, plus Workspace (`PROTECTED`) and Public memos from other people.
- Scroll the feed with page tokens, pull to refresh, and keep the last loaded page on the device when the server is unreachable.
- Browse a month grid (counts on days that have memos) or a week strip, and open a day.
- Filter both views by person or tag.
- Create, edit, pin, attach files, and delete only your own memos. Visibility is Private, Workspace, or Public, including a quick change from the memo menu and a multi-select on Mine.
- Comment on a memo. The card shows how many comments you can see and opens the thread. A comment is its own memo, posted with the same visibility as the memo it answers, and you can delete only your own.
- Drafts autosave on the device. A rejected change rolls back.

## API used (Memos 26.11.0)

Confirmed against the `26.11.0` proto (`/api`, not `/api/v1`) and a local `neosmemo/memos:26.11.0` container.

| Action | Method and path |
| --- | --- |
| Server profile | `GET /api/instance/profile` |
| Week start | `GET /api/instance/settings/GENERAL` |
| Password sign-in | `POST /api/auth/signin` with `passwordCredentials` |
| Current user | `GET /api/auth/me` |
| Sign out | `POST /api/auth/signout` |
| Create a device token | `POST /api/users/{user}/personalAccessTokens` |
| Revoke that token | `DELETE /api/users/{user}/personalAccessTokens/{token}` |
| Feed | `GET /api/memos?pageSize&pageToken&filter&orderBy=pinned desc, create_time desc` |
| One memo | `GET /api/memos/{memo}` |
| Create | `POST /api/memos` |
| Update | `PATCH /api/memos/{memo}?updateMask=content,visibility,pinned,create_time` |
| Delete | `DELETE /api/memos/{memo}` |
| Upload a file | `POST /api/attachments` |
| Replace attachments | `PATCH /api/memos/{memo}/attachments` |
| File bytes | `GET /file/attachments/{id}/{filename}` with the bearer token |
| Avatar | `GET /file/users/{username}/avatar` with the bearer token |
| Calendar counts | `GET /api/users/-/stats` (`memoCreatedTimestamps`) |
| People | `POST /api/users:batchGet` |
| List comments | `GET /api/memos/{memo}/comments?pageSize` — response field `comments` |
| Add a comment | `POST /api/memos/{memo}/comments` with the comment memo (`content`, `visibility`). The server adds the `COMMENT` relation. |
| Delete a comment | `DELETE /api/memos/{memo}` on the comment memo |

Filters are CEL, for example `creator == "users/ada" && "garden" in tags` and `created_ts >= timestamp("2026-11-08T00:00:00Z")`. Workspace visibility is the API value `PROTECTED`.

`ListMemos` excludes comments. The app also drops a memo that has `parent` set or a `COMMENT` relation pointing out from itself, so a comment does not appear as a top-level post. Comment routes were checked against the Memos `26.11.0` proto (`proto/api/memo_service.proto`: `ListMemoComments` and `CreateMemoComment` use `{parent=memos/*}` and the create body is the `comment` memo).

## What this server version does not give a third-party app

- Refresh tokens are an HttpOnly cookie. The docs say not to build a client on that cookie, so password sign-in creates a personal access token instead. Access tokens themselves expire in about 15 minutes.
- `pinned` is ignored on create. The app sets it with a follow-up update.
- There is no `displayTime` field. Creating or updating `createTime` (`updateMask=create_time`) is what the calendar and `memoCreatedTimestamps` follow. A `display_time` update is rejected.
- Tags are derived from `#hashtags` in the markdown. There is no writable tags field.
- `ListUsers` is limited to administrators. The app learns who wrote visible memos from stats and `BatchGetUsers`.
- `SPACE` visibility exists for Space members. The app shows it when present. The picker is Private, Workspace, and Public.
- Attachment and avatar bytes require `Authorization`, so the app downloads them. A plain `<img src>` would not send the token.
- `showDeleted` is ignored. Attachment list pagination is ignored; attachments come back on the memo.

## Run the web UI

```bash
npm install
npm test
npm run dev
```

The dev server is at `http://127.0.0.1:43127`. It does not contain an account. Point it at your `https://` server. For a local lab, `npm run dev` proxies `https://127.0.0.1:8443` to `MEMOS_DEV_TARGET` (default `http://127.0.0.1:5230`). That proxy exists only in development.

## Build and install the debug APK

Requires JDK 21 and an Android SDK.

```bash
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug
```

The APK is `android/app/build/outputs/apk/debug/app-debug.apk`.

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

Application id: `com.jinjjk.memos`. Cleartext HTTP is disabled. Debug builds also trust user-installed CAs so a local lab with its own certificate can be used. Release builds are made by the `Release build` workflow (see Releases).

## iOS

The iOS project is `ios/`. Bundle id `com.jinjjk.memos`, display name Memos, version 1.10.0 (10). Tokens use the Keychain (`kSecClassGenericPassword`, service `com.jinjjk.memos.secure`, this device only) through the same `SecureStore` plugin as Android (`get` / `set` / `remove`). Nothing is written to localStorage. App Transport Security stays on (`NSAllowsArbitraryLoads` is false). There are no exception domains, so every server must use HTTPS with TLS 1.2 or newer and forward secrecy. Photo library, photo library add, and camera usage strings cover attachments. Haptics ships with `@capacitor/haptics`.

The iOS app is meant to be installed with Sideloadly and a free Apple ID. The project does not enable the push entitlement, App Groups, iCloud, or associated domains. Keychain storage does not need one of those capabilities. Background fetch (`UIBackgroundModes` = `fetch`) is not a push entitlement. The unsigned IPA script still fails if an entitlements file is present.

This environment is Linux and has no Xcode and no Mac build machine, so `Memos-unsigned.ipa` is not produced here. `npm run build` and `npx cap sync ios` succeed. On a Mac with Xcode:

```bash
bash scripts/build-unsigned-ipa.sh
```

That builds the web bundle, runs `npx cap sync ios`, compiles the Release configuration with `CODE_SIGNING_ALLOWED=NO` and `CODE_SIGNING_REQUIRED=NO`, and writes `Memos-unsigned.ipa` (`Payload/App.app`, bundle id `com.jinjjk.memos`). Open that file in Sideloadly and sign it with the Apple ID. The same script runs in GitHub Actions (`.github/workflows/unsigned-ipa.yml`, `macos-latest`) and in Codemagic (`codemagic.yaml`). Both upload `Memos-unsigned.ipa`.

To open the project on a Mac instead: `open ios/App/App.xcworkspace`.

## Notifications

A new Workspace or Public memo can show a phone notification with the author's name and a short text preview. Tapping it opens that memo. Private memos never notify anyone, and their text is not put in a notification. Space memos stay quiet too, because the relay does not know who belongs to the space.

The switch is in Settings, off until you turn it on. Turning it on is what asks for notification permission (Android 13+ `POST_NOTIFICATIONS`, or the iOS prompt). Type your relay's address there, for example `https://memos.example.com/push`. It has to be `https`.

Android uses Firebase Cloud Messaging. The client file `android/app/google-services.json` (package `com.jinjjk.memos`) is not in this repository; release builds get it from a repository secret. A build without it still works: push is simply off, and `FirebaseInitProvider` is stripped so the process does not crash on launch. Turning notifications on asks Google Play services for an FCM token before it contacts the relay. If Firebase rejects the request, Settings shows the Play services status text, such as FIS_AUTH_ERROR or BAD_CONFIG, and the installed app's SHA-1 and SHA-256. Those statuses are not treated as a certificate failure. The phone registers its FCM token with the relay together with the current Memos access token. The relay checks that token against `GET /api/auth/me`, stores the username, user id, display name, and FCM token, and drops the Memos token. Before a workspace preview it checks `GET /api/users/{username}` with the relay's poll token and drops archived or deleted users. Registrations the app has not refreshed within a day are dropped too. The app refreshes on launch, resume, and feed reload, so a revoked token stops being renewed and then ages out. Sign-out deletes the registration. A token FCM reports as invalid is deleted too.

iOS cannot use remote push with a free Apple ID. The app schedules a `BGAppRefreshTask` (`com.jinjjk.memos.refresh`). When iOS runs it, the app reads the Keychain token (available after the first unlock, this device only), asks the Memos API for memos newer than the last one it saw, and posts a local notification with the same kind of preview. iOS chooses the time. Force-quitting the app stops background refresh until you open it again.

The relay is `relay/`. Run it on your own server next to Memos. See `relay/README.md` for the env vars, the service-account file (never commit that), and the reverse-proxy path. Polling is the path that avoids downloading private memos. Webhooks are optional and faster, but Memos sends them per author and includes private bodies, which the relay discards.

## Releases

The `Release build` workflow (run it from the Actions tab) builds the signed release APK on Linux and the unsigned IPA on macOS, publishes both as a GitHub release named after `package.json`'s version, and adds the new version to `sidestore/source.json`.

It needs these repository secrets: `ANDROID_KEYSTORE_B64` (the release keystore, base64), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, and optionally `GOOGLE_SERVICES_JSON_B64`. Nothing signing-related is ever committed.

Android: Settings → Updates checks the latest release here (also on launch, at most every 6 hours). It downloads the APK, checks it against `SHA256SUMS.txt`, and opens the Android installer. The first time, Android asks to allow installs from Memos. Android only installs an update signed with the same key as the installed app, so keep using the same keystore.

iOS: add `https://raw.githubusercontent.com/jinnbuttcheeks/memos-app/main/sidestore/source.json` as a source in SideStore or AltStore. The IPA is unsigned; SideStore signs it with your Apple ID. Memos also checks the latest release on launch (and from Settings → Updates) and shows a prompt. **Open SideStore** opens `sidestore://source?url=<this source, URL-encoded>` through `@capacitor/app-launcher`, where SideStore offers the update; if SideStore isn't installed it opens the GitHub release page.

## Local checks

`scripts/plan.mjs`, `scripts/seed.mjs`, and `scripts/verify.mjs` talk to a throwaway `neosmemo/memos:26.11.0` container. Passwords are generated at seed time and written outside the repo. Do not point those scripts at a real server.
