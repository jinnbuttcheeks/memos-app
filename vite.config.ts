import react from "@vitejs/plugin-react"
import { readFileSync } from "node:fs"
import { defineConfig } from "vite"

const appVersion = (JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string }).version

const lab = process.env.MEMOS_DEV_TARGET ?? "http://127.0.0.1:5230"

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  server: {
    host: "127.0.0.1",
    port: 43127,
    strictPort: true,
    proxy: {
      "/__memos": {
        target: lab,
        changeOrigin: true,
        secure: false,
        rewrite: (path) => path.replace(/^\/__memos/, ""),
      },
    },
  },
})
