import { describe, expect, it } from "vitest"
import { assertHttpsServer, classifyImage, safeLink } from "./url.ts"

describe("assertHttpsServer", () => {
  it("accepts an https origin and drops a trailing slash", () => {
    expect(assertHttpsServer("https://memos.example.com/")).toBe("https://memos.example.com")
    expect(assertHttpsServer("https://10.0.2.2:8443")).toBe("https://10.0.2.2:8443")
  })

  it("rejects cleartext, paths, and credentials", () => {
    expect(() => assertHttpsServer("http://memo.example.com")).toThrow(/https/)
    expect(() => assertHttpsServer("https://memo.example.com/memos")).toThrow(/path/)
    expect(() => assertHttpsServer("https://user:pass@memo.example.com")).toThrow(/password/)
    expect(() => assertHttpsServer("javascript:alert(1)")).toThrow()
  })
})

describe("links and images", () => {
  it("allows https and mailto links only", () => {
    expect(safeLink("https://example.com/a")).toBe("https://example.com/a")
    expect(safeLink("mailto:a@example.com")).toContain("mailto:")
    expect(safeLink("javascript:alert(1)")).toBeNull()
    expect(safeLink("data:text/html,hi")).toBeNull()
    expect(safeLink("http://example.com")).toBeNull()
  })

  it("keeps same-server files behind auth and blocks active content", () => {
    expect(classifyImage("/file/attachments/abc/a.png", "https://memo.example.com")).toEqual({
      kind: "auth",
      path: "/file/attachments/abc/a.png",
    })
    expect(classifyImage("https://memo.example.com/file/users/ada/avatar", "https://memo.example.com")?.kind).toBe("auth")
    expect(classifyImage("https://cdn.example.com/a.png", "https://memo.example.com")?.kind).toBe("remote")
    expect(classifyImage("javascript:alert(1)", "https://memo.example.com")).toBeNull()
    expect(classifyImage("/file/../secret", "https://memo.example.com")).toBeNull()
  })
})
