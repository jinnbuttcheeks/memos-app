import { Banner } from "@astryxdesign/core/Banner"
import { Capacitor } from "@capacitor/core"
import { Button } from "@astryxdesign/core/Button"
import { ProgressBar } from "@astryxdesign/core/ProgressBar"
import { formatSize } from "./release.ts"
import {
  allowInstalls,
  checkForUpdate,
  currentVersion,
  hideUpdatePrompt,
  installUpdate,
  openReleasePage,
  openSideStore,
  skipUpdate,
  updatesSupported,
  useUpdatePromptVisible,
  useUpdateState,
  type UpdateState,
} from "./updater.ts"

const isIosPlatform = () => Capacitor.getPlatform() === "ios"

function Actions({ state, compact }: { state: UpdateState; compact: boolean }) {
  const size = compact ? "sm" : "md"
  switch (state.kind) {
    case "available":
      return (
        <span className="update-actions">
          <Button label="Update" variant="primary" size={size} onClick={() => void installUpdate()} />
          {compact ? <Button label="Later" variant="ghost" size={size} onClick={skipUpdate} /> : null}
        </span>
      )
    case "sidestore":
      return (
        <span className="update-actions">
          <Button label="Open SideStore" variant="primary" size={size} onClick={() => void openSideStore()} />
          {compact ? (
            <Button label="Later" variant="ghost" size={size} onClick={skipUpdate} />
          ) : (
            <Button label="Release page" variant="ghost" size={size} onClick={() => void openReleasePage()} />
          )}
        </span>
      )
    case "permission":
      return <Button label="Allow" variant="primary" size={size} onClick={() => void allowInstalls()} />
    case "error":
      return state.update ? <Button label="Try again" variant="ghost" size={size} onClick={() => void installUpdate()} /> : null
    default:
      return null
  }
}

function describe(state: UpdateState): { title: string; detail: string } {
  switch (state.kind) {
    case "checking":
      return { title: "Checking for updates…", detail: "" }
    case "current":
      return { title: "You're up to date", detail: `Memos ${currentVersion()} is the newest release.` }
    case "available": {
      const size = formatSize(state.update.apkSize)
      return { title: `Memos ${state.update.version} is available`, detail: size ? `${size} download from GitHub.` : "Download from GitHub." }
    }
    case "sidestore":
      return { title: `Memos ${state.update.version} is available`, detail: "Update it in SideStore. Your sign-in and settings stay." }
    case "downloading":
      return { title: `Downloading Memos ${state.update.version}`, detail: `${state.percent}%` }
    case "permission":
      return {
        title: "Allow Memos to install updates",
        detail: "Turn on Allow from this source, then come back. The install picks up where it stopped.",
      }
    case "installing":
      return { title: `Installing Memos ${state.update.version}`, detail: "Finish in the Android installer." }
    case "error":
      return { title: "Update didn't finish", detail: state.message }
    default:
      return { title: "", detail: "" }
  }
}

/** Floating banner on top of the app when an update is ready or in progress. */
export function UpdatePrompt() {
  const state = useUpdateState()
  const visible = useUpdatePromptVisible()
  if (!visible) return null
  const { title, detail } = describe(state)
  return (
    <Banner
      status={state.kind === "error" ? "error" : "info"}
      title={title}
      description={
        state.kind === "downloading" ? (
          <ProgressBar value={state.percent} max={100} label="Update download" isLabelHidden />
        ) : (
          detail
        )
      }
      endContent={<Actions state={state} compact />}
      collapsible={false}
      isDismissable={state.kind !== "downloading"}
      onDismiss={state.kind === "available" || state.kind === "sidestore" ? skipUpdate : hideUpdatePrompt}
    />
  )
}

/** Settings section: current version and a manual check. On iPhone the update itself happens in SideStore. */
export function UpdateSection() {
  const state = useUpdateState()
  if (!updatesSupported()) return null
  const { title, detail } = describe(state)
  const busy = state.kind === "checking" || state.kind === "downloading" || state.kind === "installing"
  return (
    <section className="group">
      <h2>Updates</h2>
      <p>
        Version {currentVersion()}.{" "}
        {state.kind === "sidestore" || isIosPlatform()
          ? "Updates come from this app's GitHub releases and install through SideStore."
          : "Updates come from this app's GitHub releases and install over the current app."}{" "}
        Your sign-in and settings stay.
      </p>
      {state.kind === "downloading" ? <ProgressBar value={state.percent} max={100} label="Update download" hasValueLabel /> : null}
      {title && state.kind !== "downloading" ? (
        <p className="hint">
          {title}
          {detail ? `. ${detail}` : ""}
        </p>
      ) : null}
      <div className="update-row">
        <Actions state={state} compact={false} />
        {state.kind === "available" || state.kind === "sidestore" || state.kind === "permission" ? null : (
          <Button label="Check for updates" variant="ghost" width="100%" isDisabled={busy} onClick={() => void checkForUpdate(false)} />
        )}
      </div>
    </section>
  )
}
