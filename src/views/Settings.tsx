import { Button } from "@astryxdesign/core/Button"
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl"
import { Switch } from "@astryxdesign/core/Switch"
import { TextInput } from "@astryxdesign/core/TextInput"
import { Capacitor } from "@capacitor/core"
import { memo, lazy, Suspense, useEffect, useState } from "react"
import { MemosClient } from "../api/client.ts"
import { accountId, useSession } from "../auth/session.tsx"
import { Avatar } from "../ui/MemoList.tsx"
import { VISIBILITY_OPTIONS, type EditableVisibility } from "../lib/memo.ts"
import {
  ACCENTS,
  type AccentChoice,
  type ClockChoice,
  type DensityChoice,
  type MotionChoice,
  type StartTab,
  type TextChoice,
  type ThemeChoice,
  type TimeMode,
} from "../lib/prefs.ts"
import { DEFAULT_RELAY_URL, RELAY_PLACEHOLDER, disableNotifications, enableNotifications, readNotifyPrefs, saveRelayUrl, syncRegistration } from "../notify/sync.ts"
import { useMemos } from "../state/store.tsx"
import { UpdateSection } from "../update/UpdatePrompt.tsx"
const EmojiPicker = lazy(() => import("../ui/EmojiPicker.tsx").then((mod) => ({ default: mod.EmojiPicker })))

function SettingsView({ onAdd }: { onAdd: () => void }) {
  const session = useSession()
  const store = useMemos()
  const account = session.account
  const prefs = session.prefs
  const [version, setVersion] = useState("")
  const [notifyEnabled, setNotifyEnabled] = useState(false)
  const [relay, setRelay] = useState(DEFAULT_RELAY_URL)
  const [notifyStatus, setNotifyStatus] = useState("Notifications are off on this device.")
  const [notifyBusy, setNotifyBusy] = useState(false)
  const [addingEmoji, setAddingEmoji] = useState(false)

  useEffect(() => {
    if (!account) return
    let cancel = false
    void new MemosClient(account.serverUrl, account.token)
      .profile()
      .then((profile) => {
        if (!cancel) setVersion(profile.version || "")
      })
      .catch(() => undefined)
    return () => {
      cancel = true
    }
  }, [account])

  useEffect(() => {
    let cancel = false
    void readNotifyPrefs().then((stored) => {
      if (cancel) return
      setNotifyEnabled(stored.enabled)
      setRelay(stored.relayUrl)
      setNotifyStatus(stored.enabled ? steadyNotice() : "Notifications are off on this device.")
    })
    return () => {
      cancel = true
    }
  }, [account])

  if (!account) return null
  const host = account.serverUrl.replace(/^https:\/\//, "")

  const toggleNotifications = async () => {
    if (notifyBusy) return
    setNotifyBusy(true)
    try {
      if (notifyEnabled) {
        await disableNotifications(account)
        setNotifyEnabled(false)
        setNotifyStatus("Notifications are off on this device.")
        return
      }
      const result = await enableNotifications(account, relay)
      if (!result.ok) {
        setNotifyEnabled(false)
        setNotifyStatus(result.reason)
        return
      }
      setNotifyEnabled(true)
      setNotifyStatus(result.detail)
    } finally {
      setNotifyBusy(false)
    }
  }

  const commitRelay = async () => {
    try {
      const next = await saveRelayUrl(relay)
      setRelay(next)
      if (notifyEnabled) void syncRegistration(account)
    } catch (error) {
      setNotifyStatus(error instanceof Error ? error.message : "Enter the relay address.")
    }
  }

  const set = (patch: Partial<typeof prefs>) => {
    void session.setPrefs({ ...prefs, ...patch })
  }

  return (
    <div className="pane">
      <div className="topbar">
        <h1>Settings</h1>
        <p>On this device</p>
      </div>
      <div className="scroller settings">
        <section className="group">
          <div className="account-row">
            <Avatar
              user={account.user}
              name={account.user.displayName || account.user.username}
              server={account.serverUrl}
              fetchBinary={store.fetchBinary}
            />
            <div>
              <strong>{account.user.displayName || account.user.username}</strong>
              <span>@{account.user.username}</span>
              <span>{host}</span>
            </div>
          </div>
        </section>
        {session.accounts.length > 1 ? (
          <section className="group">
            <h2>Switch account</h2>
            {session.accounts.map((item) => {
              const key = accountId(item)
              const current = key === accountId(account)
              return (
                <Button
                  key={key}
                  label={`${item.user.displayName || item.user.username}, ${item.serverUrl.replace(/^https:\/\//, "")}`}
                  variant="ghost"
                  width="100%"
                  isDisabled={current}
                  onClick={() => void session.switchTo(key)}
                />
              )
            })}
          </section>
        ) : null}
        <section className="group">
          <Button label="Add an account" variant="ghost" width="100%" onClick={onAdd} />
          <Button label="Sign out" variant="destructive" width="100%" onClick={() => void session.signOut()} />
        </section>
        <section className="group">
          <h2>Appearance</h2>
          <Choice
            label="Theme"
            value={prefs.theme}
            options={[
              ["system", "System"],
              ["light", "Light"],
              ["dark", "Dark"],
            ]}
            onChange={(theme) => set({ theme: theme as ThemeChoice })}
          />
          <div className="choice">
            <span>Accent</span>
            <div className="swatches" role="radiogroup" aria-label="Accent">
              {ACCENTS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  className={prefs.accent === item.id ? "swatch on" : "swatch"}
                  aria-checked={prefs.accent === item.id}
                  aria-label={item.label}
                  style={{ background: `var(--swatch-${item.id})` }}
                  onClick={() => set({ accent: item.id as AccentChoice })}
                />
              ))}
            </div>
          </div>
          <Choice
            label="Text size"
            value={prefs.text}
            options={[
              ["default", "Default"],
              ["large", "Large"],
              ["xlarge", "Larger"],
            ]}
            onChange={(text) => set({ text: text as TextChoice })}
          />
          <Choice
            label="Feed density"
            value={prefs.density}
            options={[
              ["comfortable", "Comfortable"],
              ["compact", "Compact"],
            ]}
            onChange={(density) => set({ density: density as DensityChoice })}
          />
          <SwitchRow
            label="Reduce motion"
            detail="Stops the tab pill and sheets from moving, even when the phone allows motion"
            checked={prefs.motion === "reduce"}
            onClick={() => set({ motion: (prefs.motion === "reduce" ? "system" : "reduce") as MotionChoice })}
          />
        </section>
        <section className="group">
          <h2>Reading</h2>
          <Choice
            label="Times"
            value={prefs.time}
            options={[
              ["relative", "Relative"],
              ["absolute", "Absolute"],
            ]}
            onChange={(time) => set({ time: time as TimeMode })}
          />
          <Choice
            label="Clock"
            value={prefs.clock}
            options={[
              ["system", "System"],
              ["12", "12-hour"],
              ["24", "24-hour"],
            ]}
            onChange={(clock) => set({ clock: clock as ClockChoice })}
          />
          <Choice
            label="Start on"
            value={prefs.startTab}
            options={[
              ["feed", "Feed"],
              ["calendar", "Calendar"],
              ["mine", "Mine"],
              ["settings", "Settings"],
            ]}
            onChange={(startTab) => set({ startTab: startTab as StartTab })}
          />
        </section>
        <section className="group">
          <h2>Writing</h2>
          <Choice
            label="New memos"
            value={prefs.visibility}
            options={VISIBILITY_OPTIONS.map((option) => [option.id, option.label])}
            onChange={(visibility) => set({ visibility: visibility as EditableVisibility })}
          />
          <SwitchRow
            label="Confirm before delete"
            detail="Ask before a memo or comment is removed"
            checked={prefs.confirmDelete}
            onClick={() => set({ confirmDelete: !prefs.confirmDelete })}
          />
        </section>
        <section className="group">
          <h2>Reactions</h2>
          <p className="hint">Quick reactions on other people's memos. Tap one to remove it. Add draws from the emoji picker.</p>
          <div className="presets">
            {prefs.reactions.map((emoji) => (
              <button
                key={emoji}
                type="button"
                aria-label={`Remove ${emoji}`}
                disabled={prefs.reactions.length === 1}
                onClick={() => set({ reactions: prefs.reactions.filter((item) => item !== emoji) })}
              >
                {emoji}
              </button>
            ))}
            <Button label="Add" variant="ghost" size="sm" isDisabled={prefs.reactions.length >= 8} onClick={() => setAddingEmoji(true)} />
          </div>
        </section>
        <section className="group">
          <h2>Feedback</h2>
          <SwitchRow
            label="Haptics"
            detail="A light tap when you change tabs"
            checked={prefs.haptics}
            onClick={() => set({ haptics: !prefs.haptics })}
          />
        </section>
        <section className="group">
          <h2>Notifications</h2>
          <SwitchRow
            label="New memos"
            detail="Author and a short preview when someone posts a memo you can see"
            checked={notifyEnabled}
            disabled={notifyBusy}
            onClick={() => void toggleNotifications()}
          />
          <SwitchRow
            label="Memo text"
            detail="Show the memo text in notifications on this device. The relay still sends a short preview."
            checked={prefs.previewContent}
            onClick={() => set({ previewContent: !prefs.previewContent })}
          />
          <div className="relay-field">
            <TextInput
              label="Relay"
              type="url"
              value={relay}
              inputMode="url"
              autoCapitalize="none"
              hasAutoCorrect={false}
              hasSpellCheck={false}
              placeholder={RELAY_PLACEHOLDER}
              width="100%"
              onChange={setRelay}
              onBlur={() => void commitRelay()}
            />
          </div>
          <p className="hint">{notifyStatus} Private memos are never included.</p>
        </section>
        <section className="group">
          <h2>On this device</h2>
          <Button label="Clear saved memos" variant="ghost" width="100%" onClick={() => void store.clearCache()} />
          <p className="hint">Sign-in stays in the Android keystore or the iOS keychain. Saved memos stay on the device until you clear them or sign out.</p>
        </section>
        <UpdateSection />
        <section className="group about">
          <h2>About</h2>
          <p>Memos {__APP_VERSION__} for Android and iOS. Talks to a Memos 26 server over HTTPS.</p>
          {version ? <p>Connected server reports {version}.</p> : null}
        </section>
      </div>
      {addingEmoji ? (
        <Suspense fallback={null}>
          <EmojiPicker
            onClose={() => setAddingEmoji(false)}
            onPick={(emoji) => {
              setAddingEmoji(false)
              if (prefs.reactions.includes(emoji) || prefs.reactions.length >= 8) return
              set({ reactions: [...prefs.reactions, emoji] })
            }}
          />
        </Suspense>
      ) : null}
    </div>
  )
}

function steadyNotice(): string {
  if (Capacitor.getPlatform() === "ios") return "This iPhone checks in the background. iOS chooses when."
  if (Capacitor.getPlatform() === "android") return "Pushes are on for memos you can see."
  return "Notifications are available in the Android and iOS apps."
}

function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: [string, string][]
  onChange: (value: string) => void
}) {
  return (
    <div className="choice">
      <span>{label}</span>
      <SegmentedControl label={label} value={value} size="sm" layout="fill" onChange={onChange}>
        {options.map(([id, text]) => (
          <SegmentedControlItem key={id} value={id} label={text} />
        ))}
      </SegmentedControl>
    </div>
  )
}

function SwitchRow({
  label,
  detail,
  checked,
  disabled,
  onClick,
}: {
  label: string
  detail: string
  checked: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <div className="switch-row">
      <Switch
        label={label}
        description={detail}
        value={checked}
        isDisabled={disabled}
        isLoading={disabled}
        labelPosition="start"
        labelSpacing="spread"
        width="100%"
        onChange={() => onClick()}
      />
    </div>
  )
}

/** Memoized so a tab change in the shell does not re-render this tab. */
export const Settings = memo(SettingsView)
