import { describe, expect, it } from "vitest"
import { explainPushTokenFailure, redactPushDetail } from "./token-error.ts"

const PLANTED = `AIzaSyEXAMPLEKEYnotreal000000000000000 ${"a".repeat(120)}`

describe("explainPushTokenFailure", () => {
  it("keeps FIS_AUTH_ERROR and BAD_CONFIG as evidence instead of calling them a certificate fault", () => {
    for (const sample of [
      { code: "BAD_CONFIG", message: `FIS_AUTH_ERROR ${PLANTED}` },
      { code: "UNKNOWN", message: "IOException FIS_AUTH_ERROR" },
      { code: "BAD_CONFIG", message: "FirebaseInstallationsException BAD_CONFIG" },
    ]) {
      const text = explainPushTokenFailure({
        ...sample,
        data: { fingerprints: "SHA-1 aa:bb SHA-256 cc:dd" },
      })
      expect(text).toContain(sample.message.includes("FIS_AUTH_ERROR") ? "FIS_AUTH_ERROR" : "BAD_CONFIG")
      expect(text).not.toContain("signing certificate")
      expect(text).toContain("does not use Tailscale")
      expect(text).toContain("SHA-1 aa:bb")
      expect(text).not.toContain("AIza")
      expect(text).not.toContain("a".repeat(80))
    }
  })

  it("does not send someone with no Google connectivity to Firebase settings", () => {
    const text = explainPushTokenFailure({ code: "UNAVAILABLE", message: "SERVICE_NOT_AVAILABLE" })
    expect(text).toContain("Play services")
    expect(text).not.toContain("signing certificate")
    expect(text).toContain("does not use Tailscale")
  })

  it("keeps the generic token failure from looking like a relay error", () => {
    const text = explainPushTokenFailure({ message: "Couldn't get a push token." })
    expect(text.startsWith("Couldn't get a push token")).toBe(true)
    expect(text).toContain("Google Play services")
    expect(text).not.toContain("relay")
  })

  it("redacts secrets inside a raw detail", () => {
    expect(redactPushDetail(PLANTED)).not.toContain("AIza")
    expect(redactPushDetail(PLANTED)).not.toContain("a".repeat(80))
  })
})