import { registerPlugin, type PluginListenerHandle } from "@capacitor/core"

type AppUpdatePlugin = {
  info(): Promise<{ versionName: string; versionCode: number; canInstall: boolean }>
  openInstallSettings(): Promise<void>
  downloadAndInstall(options: { url: string; sha256: string }): Promise<{ needsPermission: boolean }>
  installDownloaded(): Promise<{ needsPermission: boolean }>
  addListener(eventName: "progress", listener: (event: { percent: number }) => void): Promise<PluginListenerHandle>
}

/** Android only. Downloads this app's release APK and opens the system installer. */
export const AppUpdate = registerPlugin<AppUpdatePlugin>("AppUpdate")
