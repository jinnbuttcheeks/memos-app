import crypto from "node:crypto"

const SCOPE = "https://www.googleapis.com/auth/firebase.messaging"
const TOKEN_URL = "https://oauth2.googleapis.com/token"

export function classifyFcmResult(status, body) {
  const details = Array.isArray(body?.error?.details) ? body.error.details : []
  const fromDetails = details.find((item) => item && typeof item.errorCode === "string")?.errorCode
  const errorCode = fromDetails || (typeof body?.error?.status === "string" ? body.error.status : "")
  const message = typeof body?.error?.message === "string" ? body.error.message : ""
  const unregistered =
    status === 404 ||
    errorCode === "UNREGISTERED" ||
    errorCode === "NOT_FOUND" ||
    errorCode === "SENDER_ID_MISMATCH" ||
    (errorCode === "INVALID_ARGUMENT" && /registration token/i.test(message))
  const ok = status >= 200 && status < 300
  const retryable = !ok && !unregistered && (status === 429 || status >= 500)
  return { ok, status, errorCode, unregistered, retryable }
}

function base64url(value) {
  return Buffer.from(value).toString("base64url")
}

export function createFcm({ projectId, serviceAccount, fetchImpl, now = () => Date.now() }) {
  if (!projectId || !serviceAccount?.client_email || !serviceAccount?.private_key) return null
  let cache = null

  async function accessToken() {
    if (cache && cache.exp > now() + 60_000) return cache.token
    const issued = Math.floor(now() / 1000)
    const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))
    const claim = base64url(
      JSON.stringify({
        iss: serviceAccount.client_email,
        scope: SCOPE,
        aud: TOKEN_URL,
        iat: issued,
        exp: issued + 3600,
      }),
    )
    const unsigned = `${header}.${claim}`
    const signer = crypto.createSign("RSA-SHA256")
    signer.update(unsigned)
    signer.end()
    const jwt = `${unsigned}.${signer.sign(serviceAccount.private_key).toString("base64url")}`
    const response = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: jwt,
      }),
    })
    const text = await response.text()
    if (!response.ok) throw new Error(`FCM auth failed (${response.status})`)
    const parsed = JSON.parse(text)
    if (!parsed.access_token) throw new Error("FCM auth failed")
    cache = { token: parsed.access_token, exp: now() + Number(parsed.expires_in || 3600) * 1000 }
    return cache.token
  }

  return {
    async send(token, push) {
      const access = await accessToken()
      const response = await fetchImpl(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${access}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: {
            token,
            data: push.data,
            android: { priority: "HIGH" },
          },
        }),
      })
      const text = await response.text()
      let body = null
      if (text) {
        try {
          body = JSON.parse(text)
        } catch {
          body = null
        }
      }
      return classifyFcmResult(response.status, body)
    },
  }
}
