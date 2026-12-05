# Memos push relay

A small service that tells registered Android phones when a new memo is posted. It runs next to your Memos server as a Docker container. iOS does not use this service: those phones check the Memos API themselves and post a local notification.

The relay never stores a Memos access token. A phone proves who it is by sending its current token once; the relay calls `GET /api/auth/me` and keeps the username, the user id (`users/…`), the display name, and the FCM token.

## What gets a notification

| Visibility | Who is notified |
| --- | --- |
| Private | Nobody. The text is not sent and not logged. |
| Space | Nobody. The relay does not know who is in the space, so it stays quiet. |
| Workspace (`PROTECTED`) | Every phone whose registration is still fresh and whose Memos user is still active, except the author. |
| Public | Same recipients as workspace. |

The lock screen shows the author's display name and a short plain-text preview. Edits do not notify. Only a newly created memo does. A comment does not: Memos sends `memos.memo.comment.created` for that, and `ListMemos` leaves comments out of the poll. If a comment still arrives as `memos.memo.created`, the relay drops it when the memo has a parent or a `COMMENT` relation.

## Why polling is the default

Memos webhooks are configured per person. A new memo fires only that author's webhooks, and Memos includes private memos in those posts. To hear about everyone, every account would have to add the relay, and private text would still cross the network (the relay would drop it, but it would have been sent).

Polling uses one personal access token. The request filter is `visibility == "PUBLIC" || visibility == "PROTECTED"`. On Memos 26.11, `ListMemos` already hides other people's private memos, and this filter hides the token's own private memos too. The relay does not download private bodies.

The cost is delay. The default interval is 20 seconds, and it cannot go below 10. A webhook is optional if you want the push to leave as soon as Memos accepts the memo. Deliveries are deduped by memo name, so running both does not double-notify.

The first poll records the newest visible memo and does not notify for anything already on the server. Phones only hear about memos created after that.

## Environment

| Variable | Required | Purpose |
| --- | --- | --- |
| `MEMOS_BASE_URL` | yes | `https://memos.example.com`. The relay refuses device registrations for any other origin. |
| `MEMOS_POLL_TOKEN` | recommended | Personal access token used to poll. Leave empty only if you rely on webhooks alone. |
| `POLL_INTERVAL_SECONDS` | no | Default `20`. Minimum `10`. |
| `FCM_PROJECT_ID` | yes, to send | `your-firebase-project`. |
| `FCM_SERVICE_ACCOUNT_FILE` | yes, to send | Path inside the container to the Firebase service-account JSON. Not a client config. |
| `WEBHOOK_SECRET` | only for webhooks | The `whsec_…` secret Memos shows for the webhook. Unsigned posts are rejected. |
| `BASE_PATH` | no | Empty when the proxy strips `/push`. Set to `/push` if the prefix reaches the container. |
| `PORT` | no | Default `8787`. |
| `DATA_DIR` | no | Default `/data`. SQLite lives here. |

Copy `.env.example` to `.env` next to this folder's compose file. Do not commit `.env` or the service-account JSON.

## Service account

In the Firebase project `your-firebase-project`:

1. Open Project settings → Service accounts.
2. Generate a new private key. That downloads a JSON file.
3. The account needs permission to send FCM. The default Firebase Admin SDK service account can, once the **Firebase Cloud Messaging API** (the HTTP v1 API, not the legacy server key) is enabled for the project.
4. On the server, save it as `relay/secrets/firebase-service-account.json` (or any path you mount). The compose file expects that path and mounts it read-only at `/run/secrets/firebase-service-account.json`.

`google-services.json` in the Android app is a different file. It stays in the app repo. This JSON does not.

## Deploy with Portainer

From this directory, with `.env` and the secret file in place:

```bash
docker compose up -d --build
```

In Portainer, create a stack from `docker-compose.yml` and set the same environment variables. The container listens on port 8787. `GET /health` returns `{"ok":true,"fcm":true,"polling":true}` when both the key file and the poll token are set.

The image runs as uid 1000. The named volume is created for you. If you bind-mount a host folder instead and the log says the database cannot be opened, `chown -R 1000:1000` that folder.

A registration is not permanent. Before each preview, and on the poll interval, the relay drops phones that have not re-registered within `REGISTRATION_TTL_HOURS` (default 24). It also calls `GET /api/users/{username}` with the poll token and drops archived or deleted users. Workspace previews are not sent until that check succeeds. The app re-registers on launch, when it returns to the foreground, and when the feed reloads, using the current Memos token. A revoked token fails `GET /api/auth/me`, so the row is not refreshed and then ages out. The Memos token is still not stored.

`ListUsers` is admin-only, so a normal poll token cannot list the instance. `GetUser` is public: the same token can read another user's `state`. `BatchGetUsers` only returns active users and omits everyone else, so a missing row is not used as proof. Archived users are `ARCHIVED` on `GetUser` and `404` when the account is gone. Current Memos also rejects archived users at sign-in, so their app cannot refresh a registration.

FCM tokens reported as `UNREGISTERED`, `NOT_FOUND`, `SENDER_ID_MISMATCH`, or not a valid registration token are deleted too. Sign-out unregisters the phone immediately.

## Tunnel

The app's relay field defaults to `https://memos.example.com/push`. It calls:

- `POST /v1/devices`
- `DELETE /v1/devices`

So the public URLs are `https://memos.example.com/push/v1/devices` and the same path with DELETE.

Point the proxy at the container and strip `/push`. Caddy:

```caddy
handle_path /push/* {
	reverse_proxy 127.0.0.1:8787
}
```

nginx:

```nginx
location /push/ {
	proxy_pass http://127.0.0.1:8787/;
}
```

`handle_path` and a `proxy_pass` with a trailing slash both remove `/push` before the relay sees the request. Leave `BASE_PATH` empty.

If the proxy keeps the prefix, set `BASE_PATH=/push` instead. Health is then `https://memos.example.com/push/health`.

The relay host must be able to reach `https://memos.example.com` (polling) and `https://fcm.googleapis.com` plus `https://oauth2.googleapis.com` (sending).

## Optional webhook

Polling is enough. Add a webhook only if you want lower latency.

In Memos, each person who posts opens Settings → Webhooks and adds:

- URL: `https://memos.example.com/push/v1/webhook`
- Signing secret: copy the `whsec_…` value into `WEBHOOK_SECRET`

Memos signs the raw body with Standard Webhooks (`webhook-id`, `webhook-timestamp`, `webhook-signature`). The relay checks that signature, ignores anything that is not `memos.memo.created`, drops comment memos, and answers `{ "code": 0 }` when it is done. A private memo is acknowledged and discarded, so Memos does not retry the private body.

If the relay URL is a LAN address, Memos blocks it unless that host is in `MEMOS_WEBHOOK_PRIVATE_NETWORK_ALLOWLIST`. A public name such as `memos.example.com` does not need the allowlist. Polling does not need it either, because the relay calls Memos, not the other way around.

## What the phone sends

`POST /v1/devices`

```json
{
  "accessToken": "<memos personal access token>",
  "fcmToken": "<fcm registration token>",
  "serverUrl": "https://memos.example.com"
}
```

The access token is used for one `GET /api/auth/me` and then dropped. `DELETE /v1/devices` with the same JSON removes that FCM token for that user.
