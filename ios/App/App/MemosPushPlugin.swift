import Capacitor
import Foundation
import UserNotifications

@objc(MemosPushPlugin)
public class MemosPushPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MemosPushPlugin"
    public let jsName = "MemosPush"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getToken", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "consumeOpen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkNow", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setContentPreview", returnType: CAPPluginReturnPromise),
    ]

    override public func load() {
        NotificationCenter.default.addObserver(self, selector: #selector(onOpen(_:)), name: .memosOpenMemo, object: nil)
        if let memo = UserDefaults.standard.string(forKey: "memos.pendingMemo"), memo.hasPrefix("memos/") {
            notifyListeners("open", data: ["memo": memo], retainUntilConsumed: true)
        }
    }

    @objc func isAvailable(_ call: CAPPluginCall) {
        call.resolve(["available": false])
    }

    @objc func requestPermission(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
            DispatchQueue.main.async {
                call.resolve(["granted": granted])
            }
        }
    }

    @objc func getToken(_ call: CAPPluginCall) {
        call.reject("This iOS build does not use remote push.")
    }

    @objc func consumeOpen(_ call: CAPPluginCall) {
        let memo = UserDefaults.standard.string(forKey: "memos.pendingMemo")
        UserDefaults.standard.removeObject(forKey: "memos.pendingMemo")
        if let memo, memo.hasPrefix("memos/") {
            call.resolve(["memo": memo])
        } else {
            call.resolve(["memo": NSNull()])
        }
    }

    @objc func setContentPreview(_ call: CAPPluginCall) {
        let enabled = call.getBool("enabled") ?? true
        UserDefaults.standard.set(enabled, forKey: "memos.previewContent")
        call.resolve()
    }

    @objc func checkNow(_ call: CAPPluginCall) {
        MemoRefresh.scheduleIfEnabled()
        MemoRefresh.shared.checkNow { posted in
            DispatchQueue.main.async {
                call.resolve(["checked": true, "posted": posted])
            }
        }
    }

    @objc private func onOpen(_ note: Notification) {
        guard let memo = note.userInfo?["memo"] as? String, memo.hasPrefix("memos/") else { return }
        UserDefaults.standard.removeObject(forKey: "memos.pendingMemo")
        notifyListeners("open", data: ["memo": memo], retainUntilConsumed: true)
    }
}
