import { Banner } from "@astryxdesign/core/Banner"
import { Button } from "@astryxdesign/core/Button"
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl"
import { TextInput } from "@astryxdesign/core/TextInput"
import { lazy, Suspense, useEffect, useState } from "react"
const SignInWash = lazy(() => import("../ui/SignInWash.tsx").then((mod) => ({ default: mod.SignInWash })))
import { ApiError, MemosClient, friendlyError } from "../api/client.ts"
import { DEFAULT_SERVER, SERVER_PLACEHOLDER } from "../api/types.ts"
import { assertHttpsServer } from "../api/url.ts"
import { useSession } from "../auth/session.tsx"

export function SignIn({ onCancel }: { onCancel?: () => void }) {
  const session = useSession()
  const [server, setServer] = useState(session.prefill?.server || DEFAULT_SERVER)
  const [method, setMethod] = useState<"password" | "token">("password")
  const [username, setUsername] = useState(session.prefill?.username || "")
  const [password, setPassword] = useState("")
  const [token, setToken] = useState("")
  const [error, setError] = useState<string | null>(session.notice)
  const [busy, setBusy] = useState(false)
  const [profile, setProfile] = useState<string | null>(null)

  useEffect(() => {
    setError(session.notice)
  }, [session.notice])

  useEffect(() => {
    let cancel = false
    setProfile(null)
    const handle = window.setTimeout(() => {
      let origin = ""
      try {
        origin = assertHttpsServer(server)
      } catch {
        return
      }
      void new MemosClient(origin, null)
        .profile()
        .then((info) => {
          if (cancel) return
          if (info.needsSetup) setProfile("This server has no accounts yet.")
          else setProfile(info.version ? `Server ${info.version}` : "Server reachable")
        })
        .catch((caught: unknown) => {
          if (cancel) return
          setProfile(caught instanceof ApiError && caught.kind === "unreachable" ? "Can't reach that server" : null)
        })
    }, 350)
    return () => {
      cancel = true
      window.clearTimeout(handle)
    }
  }, [server])

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      if (method === "password") {
        await session.signIn({ method: "password", server, username, password })
      } else {
        await session.signIn({ method: "token", server, token })
      }
      setPassword("")
      setToken("")
    } catch (caught) {
      setError(caught instanceof ApiError ? friendlyError(caught, "signin") : caught instanceof Error ? caught.message : "Couldn't sign in.")
      setBusy(false)
    }
  }

  return (
    <main className="signin">
      <Suspense fallback={null}>
        <SignInWash />
      </Suspense>
      <div className="signin-card">
        <p className="wordmark">Memos</p>
        <h1>Sign in</h1>
        <p className="lede">Your notes, and the ones people on this server chose to share. Sign-up stays on the server.</p>
        {onCancel ? <Button label="Back" variant="ghost" size="sm" onClick={onCancel} /> : null}
        <TextInput
          label="Server"
          type="url"
          value={server}
          placeholder={SERVER_PLACEHOLDER}
          inputMode="url"
          autoCapitalize="none"
          hasAutoCorrect={false}
          hasSpellCheck={false}
          width="100%"
          onChange={setServer}
        />
        {profile ? <p className="hint">{profile}</p> : null}
        <SegmentedControl label="Sign-in method" value={method} size="sm" layout="fill" onChange={(value) => setMethod(value as "password" | "token")}>
          <SegmentedControlItem value="password" label="Password" />
          <SegmentedControlItem value="token" label="Access token" />
        </SegmentedControl>
        {method === "password" ? (
          <>
            <TextInput
              label="Username"
              value={username}
              autoCapitalize="none"
              hasAutoCorrect={false}
              autoComplete="username"
              width="100%"
              onChange={setUsername}
            />
            <TextInput label="Password" type="password" value={password} autoComplete="current-password" width="100%" onChange={setPassword} />
          </>
        ) : (
          <TextInput
            label="Personal access token"
            type="password"
            value={token}
            autoCapitalize="none"
            hasAutoCorrect={false}
            autoComplete="off"
            hasSpellCheck={false}
            placeholder="memos_pat_…"
            width="100%"
            onChange={setToken}
          />
        )}
        {error ? <Banner status="error" title={error} collapsible={false} /> : null}
        <Button label={busy ? "Signing in…" : "Sign in"} variant="primary" width="100%" isDisabled={busy} onClick={() => void submit()} />
      </div>
    </main>
  )
}
