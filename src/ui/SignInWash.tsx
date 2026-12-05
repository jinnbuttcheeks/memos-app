import { useEffect } from "react"

/** Soft accent wash behind sign-in. Pauses while the page is hidden. */
export function SignInWash() {
  useEffect(() => {
    const root = document.documentElement
    const sync = () => {
      if (document.hidden) root.dataset.washPause = ""
      else delete root.dataset.washPause
    }
    sync()
    document.addEventListener("visibilitychange", sync)
    return () => {
      document.removeEventListener("visibilitychange", sync)
      delete root.dataset.washPause
    }
  }, [])
  return (
    <div className="signin-wash" aria-hidden="true">
      <span />
      <span />
      <span />
    </div>
  )
}
