import { describe, expect, it } from "vitest"
import {
  checksumFor,
  compareVersions,
  dueForCheck,
  CHECK_EVERY_MS,
  parseVersion,
  pickIosUpdate,
  pickUpdate,
  RELEASES_PAGE,
  SIDESTORE_SOURCE_URL,
  sideStoreSourceLink,
  type GithubRelease,
} from "./release.ts"

const base = "https://github.com/jinnbuttcheeks/memos-app/releases/download/v1.9.0/"

function release(overrides: Partial<GithubRelease> = {}): GithubRelease {
  return {
    tag_name: "v1.9.0",
    body: "Notes",
    html_url: "https://github.com/jinnbuttcheeks/memos-app/releases/tag/v1.9.0",
    assets: [
      { name: "Memos-1.9.0.apk", browser_download_url: `${base}Memos-1.9.0.apk`, size: 5_000_000 },
      { name: "Memos-1.9.0-unsigned.ipa", browser_download_url: `${base}Memos-1.9.0-unsigned.ipa` },
      { name: "SHA256SUMS.txt", browser_download_url: `${base}SHA256SUMS.txt` },
    ],
    ...overrides,
  }
}

describe("versions", () => {
  it("parses and compares", () => {
    expect(parseVersion("v1.9.0")).toEqual([1, 9, 0])
    expect(parseVersion("nope")).toBeNull()
    expect(compareVersions("1.9.0", "1.8.3")).toBeGreaterThan(0)
    expect(compareVersions("1.10.0", "1.9.9")).toBeGreaterThan(0)
    expect(compareVersions("1.8.3", "1.8.3")).toBe(0)
    expect(compareVersions("1.8", "1.8.0")).toBe(0)
    expect(compareVersions("1.8.2", "1.8.3")).toBeLessThan(0)
    expect(compareVersions("junk", "1.0.0")).toBe(0)
  })
})

describe("pickUpdate", () => {
  it("returns the apk when newer", () => {
    const update = pickUpdate(release(), "1.8.3")
    expect(update?.version).toBe("1.9.0")
    expect(update?.apkName).toBe("Memos-1.9.0.apk")
    expect(update?.checksumsUrl).toBe(`${base}SHA256SUMS.txt`)
    expect(update?.apkSize).toBe(5_000_000)
  })
  it("ignores same, older, drafts and prereleases", () => {
    expect(pickUpdate(release(), "1.9.0")).toBeNull()
    expect(pickUpdate(release(), "2.0.0")).toBeNull()
    expect(pickUpdate(release({ draft: true }), "1.8.3")).toBeNull()
    expect(pickUpdate(release({ prerelease: true }), "1.8.3")).toBeNull()
  })
  it("ignores assets hosted elsewhere", () => {
    const other = release({ assets: [{ name: "Memos.apk", browser_download_url: "https://evil.example/Memos.apk" }] })
    expect(pickUpdate(other, "1.8.3")).toBeNull()
  })
})

describe("checksumFor", () => {
  const hash = "a".repeat(64)
  it("finds the matching line", () => {
    const text = `${"b".repeat(64)}  Memos-1.9.0-unsigned.ipa\n${hash}  Memos-1.9.0.apk\n`
    expect(checksumFor(text, "Memos-1.9.0.apk")).toBe(hash)
    expect(checksumFor(`${hash.toUpperCase()} *Memos-1.9.0.apk`, "Memos-1.9.0.apk")).toBe(hash)
    expect(checksumFor(text, "Other.apk")).toBeNull()
  })
})

describe("dueForCheck", () => {
  it("throttles", () => {
    expect(dueForCheck(null, 1000)).toBe(true)
    expect(dueForCheck(1000, 1000 + CHECK_EVERY_MS - 1)).toBe(false)
    expect(dueForCheck(1000, 1000 + CHECK_EVERY_MS)).toBe(true)
    expect(dueForCheck(5000, 1000)).toBe(true)
  })
})

describe("pickIosUpdate", () => {
  it("offers a newer release that carries an IPA", () => {
    expect(pickIosUpdate(release(), "1.8.3")).toEqual({
      version: "1.9.0",
      notes: "Notes",
      pageUrl: "https://github.com/jinnbuttcheeks/memos-app/releases/tag/v1.9.0",
    })
  })
  it("ignores same, older, prereleases and releases without an IPA", () => {
    expect(pickIosUpdate(release(), "1.9.0")).toBeNull()
    expect(pickIosUpdate(release({ prerelease: true }), "1.8.3")).toBeNull()
    expect(pickIosUpdate(release({ assets: release().assets?.filter((a) => !a.name.endsWith(".ipa")) }), "1.8.3")).toBeNull()
  })
  it("falls back to the releases page for foreign or missing links", () => {
    expect(pickIosUpdate(release({ html_url: "https://evil.example/x" }), "1.8.3")?.pageUrl).toBe(RELEASES_PAGE)
    expect(pickIosUpdate(release({ html_url: undefined }), "1.8.3")?.pageUrl).toBe(RELEASES_PAGE)
  })
})

describe("sideStoreSourceLink", () => {
  it("opens this app's source in SideStore", () => {
    expect(sideStoreSourceLink()).toBe(
      "sidestore://source?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjinnbuttcheeks%2Fmemos-app%2Fmain%2Fsidestore%2Fsource.json",
    )
    expect(decodeURIComponent(sideStoreSourceLink().split("url=")[1])).toBe(SIDESTORE_SOURCE_URL)
  })
})
