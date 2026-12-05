import { createServer as createHttps } from "node:https"
import { request as httpRequest } from "node:http"
import { readFileSync } from "node:fs"

const key = readFileSync("/tmp/memos-lab/tls/server.key")
const cert = readFileSync("/tmp/memos-lab/tls/server.crt")
const targetPort = Number(process.env.MEMOS_HTTP_PORT ?? 5230)
const listenPort = Number(process.env.MEMOS_TLS_PORT ?? 8443)

createHttps({ key, cert }, (req, res) => {
  const upstream = httpRequest(
    {
      host: "127.0.0.1",
      port: targetPort,
      method: req.method,
      path: req.url,
      headers: { ...req.headers, host: `127.0.0.1:${targetPort}` },
    },
    (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers)
      up.pipe(res)
    },
  )
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502)
    res.end()
  })
  req.pipe(upstream)
}).listen(listenPort, "0.0.0.0", () => {
  console.log(`https://0.0.0.0:${listenPort} -> http://127.0.0.1:${targetPort}`)
})
