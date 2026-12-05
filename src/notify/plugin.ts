import { registerPlugin, type PluginListenerHandle } from "@capacitor/core"

type MemosPushPlugin = {
  isAvailable(): Promise<{ available: boolean }>
  requestPermission(): Promise<{ granted: boolean }>
  getToken(): Promise<{ token: string }>
  consumeOpen(): Promise<{ memo: string | null }>
  checkNow(): Promise<{ checked: boolean; posted: number }>
  setContentPreview(options: { enabled: boolean }): Promise<void>
  addListener(eventName: "open", listener: (event: { memo?: string }) => void): Promise<PluginListenerHandle>
}

export const MemosPush = registerPlugin<MemosPushPlugin>("MemosPush")
