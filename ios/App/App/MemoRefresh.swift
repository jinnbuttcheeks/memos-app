import BackgroundTasks
import Foundation
import UserNotifications

/// Background fetch for sideloaded iOS builds. There is no push entitlement.
/// The Memos token stays in the Keychain (`AfterFirstUnlock`, this device only).
final class MemoRefresh: NSObject, UNUserNotificationCenterDelegate {
    static let shared = MemoRefresh()
    static let taskId = "com.jinjjk.memos.refresh"
    private let service = "com.jinjjk.memos.secure"
    private let cursorKey = "notify.cursor.v1"
    private let notifyKey = "notify.v1"
    private var inFlight: URLSessionDataTask?
    private let taskLock = NSLock()

    static func install() {
        UNUserNotificationCenter.current().delegate = shared
        BGTaskScheduler.shared.register(forTaskWithIdentifier: taskId, using: nil) { task in
            guard let refresh = task as? BGAppRefreshTask else {
                task.setTaskCompleted(success: false)
                return
            }
            shared.handle(refresh)
        }
    }

    static func scheduleIfEnabled() {
        guard shared.notificationsEnabled() else { return }
        let request = BGAppRefreshTaskRequest(identifier: taskId)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        try? BGTaskScheduler.shared.submit(request)
    }

    func handle(_ task: BGAppRefreshTask) {
        MemoRefresh.scheduleIfEnabled()
        let gate = CompletionGate()
        task.expirationHandler = { [weak self] in
            self?.taskLock.lock()
            self?.inFlight?.cancel()
            self?.taskLock.unlock()
            gate.run { task.setTaskCompleted(success: false) }
        }
        checkNow { _ in
            gate.run { task.setTaskCompleted(success: true) }
        }
    }

    func checkNow(completion: @escaping (Int) -> Void) {
        guard notificationsEnabled() else {
            completion(0)
            return
        }
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let allowed = settings.authorizationStatus == .authorized
                || settings.authorizationStatus == .provisional
                || settings.authorizationStatus == .ephemeral
            guard allowed, let account = self.activeAccount(), account.serverUrl.hasPrefix("https://") else {
                completion(0)
                return
            }
            self.fetchMemos(account: account) { result in
                switch result {
                case .failure:
                    completion(0)
                case .success(let memos):
                    self.resolveNames(account: account, memos: memos) { labels in
                        let posted = self.publish(account: account, memos: memos, labels: labels)
                        completion(posted)
                    }
                }
            }
        }
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .list, .sound])
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        if let memo = response.notification.request.content.userInfo["memo"] as? String, memo.hasPrefix("memos/") {
            UserDefaults.standard.set(memo, forKey: "memos.pendingMemo")
            NotificationCenter.default.post(name: .memosOpenMemo, object: nil, userInfo: ["memo": memo])
        }
        completionHandler()
    }

    private func notificationsEnabled() -> Bool {
        guard let raw = KeychainStore.read(service: service, account: notifyKey),
              let data = raw.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else { return false }
        return (obj["enabled"] as? Bool) == true
    }

    private func activeAccount() -> StoredAccount? {
        guard let raw = KeychainStore.read(service: service, account: "accounts.v1"),
              let data = raw.data(using: .utf8),
              let list = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]]
        else { return nil }
        let accounts: [StoredAccount] = list.compactMap { item in
            guard let server = item["serverUrl"] as? String,
                  let token = item["token"] as? String,
                  let user = item["user"] as? [String: Any],
                  let name = user["name"] as? String,
                  let username = user["username"] as? String
            else { return nil }
            let display = (user["displayName"] as? String) ?? username
            return StoredAccount(serverUrl: server, token: token, userName: name, username: username, displayName: display)
        }
        let active = KeychainStore.read(service: service, account: "active.v1")
        if let active {
            return accounts.first { "\($0.serverUrl)|\($0.userName)" == active } ?? accounts.first
        }
        return accounts.first
    }

    private func fetchMemos(account: StoredAccount, completion: @escaping (Result<[FetchedMemo], Error>) -> Void) {
        guard var components = URLComponents(string: account.serverUrl + "/api/memos") else {
            completion(.failure(URLError(.badURL)))
            return
        }
        components.queryItems = [
            URLQueryItem(name: "pageSize", value: "30"),
            URLQueryItem(name: "orderBy", value: "create_time desc"),
            URLQueryItem(name: "filter", value: "visibility == \"PUBLIC\" || visibility == \"PROTECTED\""),
        ]
        guard let url = components.url else {
            completion(.failure(URLError(.badURL)))
            return
        }
        http(url: url, method: "GET", token: account.token, body: nil) { result in
            switch result {
            case .failure(let error):
                completion(.failure(error))
            case .success(let (status, data)):
                guard (200..<300).contains(status),
                      let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let rows = obj["memos"] as? [[String: Any]]
                else {
                    completion(.failure(URLError(.badServerResponse)))
                    return
                }
                let memos = rows.compactMap { FetchedMemo(json: $0) }
                completion(.success(memos))
            }
        }
    }

    private func resolveNames(account: StoredAccount, memos: [FetchedMemo], completion: @escaping ([String: String]) -> Void) {
        let names = Array(Set(memos.map(\.creator).filter { $0.hasPrefix("users/") }))
        guard !names.isEmpty, let url = URL(string: account.serverUrl + "/api/users:batchGet") else {
            completion([:])
            return
        }
        let body = try? JSONSerialization.data(withJSONObject: ["names": names])
        http(url: url, method: "POST", token: account.token, body: body) { result in
            var labels: [String: String] = [:]
            if case .success(let (status, data)) = result,
               (200..<300).contains(status),
               let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let users = obj["users"] as? [[String: Any]] {
                for user in users {
                    guard let name = user["name"] as? String else { continue }
                    let display = (user["displayName"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                    let username = (user["username"] as? String) ?? ""
                    labels[name] = display.isEmpty ? (username.isEmpty ? "New memo" : username) : display
                }
            }
            completion(labels)
        }
    }

    private func publish(account: StoredAccount, memos: [FetchedMemo], labels: [String: String]) -> Int {
        let key = "\(account.serverUrl)|\(account.userName)"
        var map = cursorMap()
        let cursor = map[key]
        let shareable = memos.filter { $0.visibility == "PUBLIC" || $0.visibility == "PROTECTED" }
        guard let newest = shareable.max(by: { timeOf($0.createTime) < timeOf($1.createTime) }) else { return 0 }
        if cursor == nil {
            map[key] = ["createTime": newest.createTime, "name": newest.name]
            writeCursor(map)
            return 0
        }
        let fresh = shareable.filter { memo in
            memo.creator != account.userName && isNewer(memo.createTime, memo.name, than: cursor)
        }
        let ordered = fresh.sorted { timeOf($0.createTime) > timeOf($1.createTime) }
        for memo in ordered.prefix(8) {
            let content = UNMutableNotificationContent()
            content.title = labels[memo.creator] ?? "New memo"
            content.body = Self.showsPreview() ? Self.previewText(memo.content) : "New memo"
            content.sound = .default
            content.userInfo = ["memo": memo.name]
            let request = UNNotificationRequest(identifier: memo.name, content: content, trigger: nil)
            UNUserNotificationCenter.current().add(request)
        }
        if isNewer(newest.createTime, newest.name, than: cursor) {
            map[key] = ["createTime": newest.createTime, "name": newest.name]
            writeCursor(map)
        }
        return min(8, ordered.count)
    }

    private func cursorMap() -> [String: [String: String]] {
        guard let raw = KeychainStore.read(service: service, account: cursorKey),
              let data = raw.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else { return [:] }
        var map: [String: [String: String]] = [:]
        for (key, value) in obj {
            guard let item = value as? [String: Any],
                  let createTime = item["createTime"] as? String,
                  let name = item["name"] as? String
            else { continue }
            map[key] = ["createTime": createTime, "name": name]
        }
        return map
    }

    private func writeCursor(_ map: [String: [String: String]]) {
        guard let data = try? JSONSerialization.data(withJSONObject: map),
              let raw = String(data: data, encoding: .utf8)
        else { return }
        try? KeychainStore.write(service: service, account: cursorKey, value: raw)
    }

    private func isNewer(_ time: String, _ name: String, than cursor: [String: String]?) -> Bool {
        guard let cursor, let cursorTime = cursor["createTime"], let cursorName = cursor["name"] else { return true }
        let left = timeOf(time)
        let right = timeOf(cursorTime)
        if left > right { return true }
        if left < right { return false }
        return name != cursorName
    }

    private func timeOf(_ value: String) -> TimeInterval {
        parsed(value)?.timeIntervalSince1970 ?? 0
    }

    private func parsed(_ value: String) -> Date? {
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = fractional.date(from: value) { return date }
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        return plain.date(from: value)
    }

    private func http(url: URL, method: String, token: String, body: Data?, completion: @escaping (Result<(Int, Data), Error>) -> Void) {
        var request = URLRequest(url: url, timeoutInterval: 20)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        if let body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let task = URLSession.shared.dataTask(with: request) { data, response, error in
            if let error {
                completion(.failure(error))
                return
            }
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            completion(.success((status, data ?? Data())))
        }
        taskLock.lock()
        inFlight = task
        taskLock.unlock()
        task.resume()
    }

    /// This device can hide the memo text. The relay still sends a short preview.
    static func showsPreview() -> Bool {
        if UserDefaults.standard.object(forKey: "memos.previewContent") == nil { return true }
        return UserDefaults.standard.bool(forKey: "memos.previewContent")
    }

    /// Keep in step with relay/src/preview.js and src/notify/preview.ts.
    static func previewText(_ content: String) -> String {
        var text = content
        text = replace("```[A-Za-z0-9_-]*\\n?([\\s\\S]*?)```", in: text, with: " $1 ")
        text = replace("`([^`]+)`", in: text, with: "$1")
        text = replace("!\\[[^\\]]*\\]\\([^)]*\\)", in: text, with: " ")
        text = replace("\\[([^\\]]*)\\]\\([^)]*\\)", in: text, with: "$1")
        text = replace("(?m)^#{1,6}[ \\t]+", in: text, with: "")
        text = replace("[*_]{1,3}", in: text, with: "")
        text = replace("<[^>\\n]+>", in: text, with: " ")
        text = replace("\\s+", in: text, with: " ").trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty { return "New memo" }
        if text.count <= 140 { return text }
        let end = text.index(text.startIndex, offsetBy: 139)
        return text[..<end].trimmingCharacters(in: .whitespacesAndNewlines) + "…"
    }

    private static func replace(_ pattern: String, in text: String, with template: String) -> String {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return text }
        let range = NSRange(text.startIndex..., in: text)
        return regex.stringByReplacingMatches(in: text, range: range, withTemplate: template)
    }
}

private struct StoredAccount {
    let serverUrl: String
    let token: String
    let userName: String
    let username: String
    let displayName: String
}

private struct FetchedMemo {
    let name: String
    let creator: String
    let content: String
    let visibility: String
    let createTime: String

    init?(json: [String: Any]) {
        guard let name = json["name"] as? String, name.hasPrefix("memos/") else { return nil }
        let visibility = (json["visibility"] as? String) ?? ""
        let shareable = visibility == "PUBLIC" || visibility == "PROTECTED"
        self.name = name
        self.creator = (json["creator"] as? String) ?? ""
        self.visibility = visibility
        self.createTime = (json["createTime"] as? String) ?? ""
        self.content = shareable ? ((json["content"] as? String) ?? "") : ""
    }
}

private final class CompletionGate {
    private var done = false
    private let lock = NSLock()

    func run(_ body: () -> Void) {
        lock.lock()
        defer { lock.unlock() }
        if done { return }
        done = true
        body()
    }
}

extension Notification.Name {
    static let memosOpenMemo = Notification.Name("memosOpenMemo")
}
