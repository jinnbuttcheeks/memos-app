const LAB_ORIGIN = import.meta.env.VITE_DEV_PROXY_ORIGIN as string | undefined

/** Accept only an https origin. Rejects paths, credentials, and cleartext. */
export function assertHttpsServer(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) throw new Error("Enter the server address.")
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    throw new Error("Enter a full address, like https://memo.example.com.")
  }
  if (url.protocol !== "https:") {
    throw new Error("The server address has to start with https://.")
  }
  if (url.username || url.password) {
    throw new Error("Don't put a username or password in the server address.")
  }
  if (url.pathname !== "/" && url.pathname !== "") {
    throw new Error("Use the server address only, without a path.")
  }
  if (url.search || url.hash) {
    throw new Error("Use the server address only, without a query or hash.")
  }
  return url.origin
}

export function resolveRequestUrl(server: string, path: string): string {
  if (!path.startsWith("/")) throw new Error("API path must start with /")
  if (import.meta.env.DEV && LAB_ORIGIN && server === LAB_ORIGIN) {
    return `/__memos${path}`
  }
  return `${server}${path}`
}

export function safeLink(href: string | undefined): string | null {
  if (!href) return null
  const raw = href.trim()
  if (!raw || raw.startsWith("//") || raw.startsWith("javascript:") || raw.startsWith("data:")) {
    return null
  }
  try {
    const url = new URL(raw)
    if (url.protocol === "https:" || url.protocol === "mailto:") return url.href
    return null
  } catch {
    return null
  }
}

type ImageRef =
  | { kind: "auth"; path: string }
  | { kind: "remote"; url: string }

/** Classify a markdown or avatar image. Same-server files are fetched with the bearer token. */
export function classifyImage(src: string | undefined, server: string): ImageRef | null {
  if (!src) return null
  const raw = src.trim()
  if (!raw || raw.startsWith("javascript:") || raw.startsWith("data:") || raw.startsWith("blob:")) {
    return null
  }
  if (raw.startsWith("/file/") && !raw.includes("..") && !raw.includes("\\") && !raw.includes("//")) {
    return { kind: "auth", path: raw }
  }
  try {
    const url = new URL(raw)
    if (url.protocol !== "https:") return null
    if (url.origin === server) {
      return { kind: "auth", path: `${url.pathname}${url.search}` }
    }
    return { kind: "remote", url: url.href }
  } catch {
    return null
  }
}

export function withThumbnail(path: string): string {
  if (path.includes("thumbnail=")) return path
  return path.includes("?") ? `${path}&thumbnail=true` : `${path}?thumbnail=true`
}
