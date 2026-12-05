import { DatabaseSync } from "node:sqlite"

export function openStore(path) {
  const db = new DatabaseSync(path)
  try {
    db.exec("PRAGMA journal_mode = WAL")
  } catch {
    /* an in-memory database keeps the default journal */
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS devices (
      fcm_token TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      user_name TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS profiles (
      user_name TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      display_name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS deliveries (
      memo_name TEXT NOT NULL,
      fcm_token TEXT NOT NULL,
      PRIMARY KEY (memo_name, fcm_token)
    );
    CREATE TABLE IF NOT EXISTS handled (
      memo_name TEXT PRIMARY KEY,
      handled_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS webhook_ids (
      webhook_id TEXT PRIMARY KEY,
      seen_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)

  return {
    upsertDevice({ fcmToken, username, userName, displayName }) {
      db.prepare(
        `INSERT INTO devices (fcm_token, username, user_name, display_name, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(fcm_token) DO UPDATE SET
           username = excluded.username,
           user_name = excluded.user_name,
           display_name = excluded.display_name,
           updated_at = excluded.updated_at`,
      ).run(fcmToken, username, userName, displayName || "", new Date().toISOString())
    },
    removeDevice({ userName, fcmToken }) {
      const result = db.prepare("DELETE FROM devices WHERE fcm_token = ? AND user_name = ?").run(fcmToken, userName)
      return result.changes > 0
    },
    listDevices() {
      return db
        .prepare(
          "SELECT fcm_token AS fcmToken, username, user_name AS userName, display_name AS displayName, updated_at AS updatedAt FROM devices",
        )
        .all()
    },
    setDeviceUpdatedAt(fcmToken, updatedAt) {
      db.prepare("UPDATE devices SET updated_at = ? WHERE fcm_token = ?").run(updatedAt, fcmToken)
    },
    pruneToken(fcmToken) {
      db.prepare("DELETE FROM devices WHERE fcm_token = ?").run(fcmToken)
    },
    pruneUser(userName) {
      db.prepare("DELETE FROM devices WHERE user_name = ?").run(userName)
    },
    upsertProfile(user) {
      if (!user?.name) return
      db.prepare(
        `INSERT INTO profiles (user_name, username, display_name) VALUES (?, ?, ?)
         ON CONFLICT(user_name) DO UPDATE SET username = excluded.username, display_name = excluded.display_name`,
      ).run(user.name, user.username || "", user.displayName || user.username || "")
    },
    profile(userName) {
      return db.prepare("SELECT user_name AS userName, username, display_name AS displayName FROM profiles WHERE user_name = ?").get(userName) ?? null
    },
    wasDelivered(memoName, fcmToken) {
      return Boolean(db.prepare("SELECT 1 AS ok FROM deliveries WHERE memo_name = ? AND fcm_token = ?").get(memoName, fcmToken))
    },
    markDelivered(memoName, fcmToken) {
      db.prepare("INSERT OR IGNORE INTO deliveries (memo_name, fcm_token) VALUES (?, ?)").run(memoName, fcmToken)
    },
    wasHandled(memoName) {
      return Boolean(db.prepare("SELECT 1 AS ok FROM handled WHERE memo_name = ?").get(memoName))
    },
    markHandled(memoName) {
      db.prepare("INSERT OR IGNORE INTO handled (memo_name, handled_at) VALUES (?, ?)").run(memoName, new Date().toISOString())
    },
    hasWebhook(id) {
      return Boolean(db.prepare("SELECT 1 AS ok FROM webhook_ids WHERE webhook_id = ?").get(id))
    },
    rememberWebhook(id, nowSeconds) {
      db.prepare("DELETE FROM webhook_ids WHERE seen_at < ?").run(nowSeconds - 60 * 60)
      db.prepare("INSERT OR IGNORE INTO webhook_ids (webhook_id, seen_at) VALUES (?, ?)").run(id, nowSeconds)
    },
    getCursor() {
      const row = db.prepare("SELECT value FROM state WHERE key = 'cursor'").get()
      if (!row?.value) return null
      try {
        const parsed = JSON.parse(row.value)
        if (!parsed?.createTime || !parsed?.name) return null
        return { createTime: String(parsed.createTime), name: String(parsed.name) }
      } catch {
        return null
      }
    },
    setCursor(cursor) {
      db.prepare("INSERT INTO state (key, value) VALUES ('cursor', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
        JSON.stringify({ createTime: cursor.createTime, name: cursor.name }),
      )
    },
    close() {
      db.close()
    },
  }
}
