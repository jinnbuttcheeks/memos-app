import { Theme } from "@astryxdesign/core/theme"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./App.tsx"
import { useSession, SessionProvider } from "./auth/session.tsx"
import { memosTheme } from "./theme/memos.js"
import "./styles.css"

function ThemedApp() {
  const session = useSession()
  return (
    <Theme theme={memosTheme} mode={session.prefs.theme}>
      <App />
    </Theme>
  )
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SessionProvider>
      <ThemedApp />
    </SessionProvider>
  </StrictMode>,
)
