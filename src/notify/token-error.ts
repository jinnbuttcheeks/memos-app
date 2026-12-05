type PushTokenFailure = {
  message?: string
  code?: string
  data?: { fingerprints?: string }
}

const OFFLINE =
  "The phone couldn't reach Google Play services for a push token. Check that the phone is online and Play services is updated. This step does not contact the Memos server and it does not use Tailscale."

const WAIT = "Google asked this phone to wait before issuing another push token. Try again in a few minutes."

function textOf(error: unknown): PushTokenFailure {
  if (!error || typeof error !== "object") return { message: error instanceof Error ? error.message : "" }
  const record = error as PushTokenFailure & Error
  return {
    message: typeof record.message === "string" ? record.message : "",
    code: typeof record.code === "string" ? record.code : "",
    data: record.data,
  }
}

/** Drop API keys and long opaque strings before anything is shown. */
export function redactPushDetail(value: string): string {
  const cleaned = value
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, "[redacted]")
    .replace(/\b[A-Za-z0-9_-]{80,}\b/g, "[redacted]")
    .replace(/\s+/g, " ")
    .trim()
  return cleaned.length > 160 ? cleaned.slice(0, 160) : cleaned
}

/**
 * Turn a native FCM token failure into one safe sentence.
 * This runs only after Firebase init succeeded and before the relay is contacted.
 */
export function explainPushTokenFailure(error: unknown): string {
  const parsed = textOf(error)
  const code = (parsed.code || "").toUpperCase()
  const message = parsed.message || ""
  const haystack = `${code} ${message}`.toUpperCase()
  const fingerprints = redactPushDetail(parsed.data?.fingerprints || "")
  const withPrints = fingerprints ? ` Installed app: ${fingerprints}` : ""
  if (haystack.includes("SERVICE_NOT_AVAILABLE") || code === "UNAVAILABLE") {
    return OFFLINE
  }
  if (haystack.includes("TOO_MANY_REQUESTS")) {
    return WAIT
  }
  const detail = redactPushDetail(message.replace(/^Couldn't get a push token\.?\s*/i, ""))
  const extra = detail ? ` (${code || "error"}: ${detail})` : ""
  return `Couldn't get a push token${extra}. This step talks to Google Play services, not the Memos server, and it does not use Tailscale.${withPrints}`
}
