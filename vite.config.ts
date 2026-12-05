import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const lab = process.env.MEMOS_DEV_TARGET ?? "http://127.0.0.1:5230"

export default defineConfig({
  plugins: [react()],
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
