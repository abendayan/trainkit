import UIKit
import WebKit
import SwiftUI
import ClerkKit
import OSLog
import UserNotifications

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Process-wide services must still start on a HealthKit background wake,
        // when UIKit has not connected a window scene.
        NativeAccount.shared.configure()
        CoachingPush.shared.start()
        HealthSync.shared.start()
        return true
    }

    func application(_ application: UIApplication, configurationForConnecting connectingSceneSession: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        // Keep one training window: the bundled loopback origin and account
        // state are deliberately shared, not independent document windows.
        let configuration = UISceneConfiguration(name: "Trainkit", sessionRole: connectingSceneSession.role)
        configuration.sceneClass = UIWindowScene.self
        configuration.delegateClass = SceneDelegate.self
        return configuration
    }
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        CoachingPush.shared.registered(deviceToken)
    }
    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        CoachingPush.shared.registrationFailed()
    }
    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        Self.handleAuthCallback(url)
    }
    static func handleAuthCallback(_ url: URL) -> Bool {
        guard NativeAccount.shared.isConfigured,
              url.scheme == Bundle.main.bundleIdentifier, url.host == "callback" else { return false }
        Task { _ = try? await Clerk.shared.handle(url) }
        return true
    }
}

final class CompanionViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    private let server = BundleServer()
    private let health = HealthReader()
    private let calendars = CalendarService()
    private var webView: WKWebView!
    private var shareURL: URL?
    private var documentID = UUID()
    private var pendingRequests = Set<String>()
    private weak var signInController: UIViewController?
    private let launchPanel = UIStackView()
    private let launchLabel = UILabel()
    private let launchSpinner = UIActivityIndicatorView(style: .medium)
    private let launchRetry = UIButton(type: .system)
    private var launchTimeout: DispatchWorkItem?
    private var interfaceReady = false
    private var automaticReloads = 0
    private var sceneDisconnected = false
    private let launchLog = Logger(subsystem: "app.trainkit.companion", category: "Launch")
    override func viewDidLoad() {
        super.viewDidLoad()
        // Match the shared light training shell; do not alter account storage.
        let brandBackground = UIColor(red: 244.0/255, green: 248.0/255, blue: 247.0/255, alpha: 1)
        let brandPrimary = UIColor(red: 6.0/255, green: 75.0/255, blue: 67.0/255, alpha: 1)
        view.backgroundColor = brandBackground
        view.tintColor = brandPrimary
        do { try PrivateWebStorage.prepare() }
        catch {
            view.backgroundColor = .systemBackground
            let label = UILabel()
            label.translatesAutoresizingMaskIntoConstraints = false
            label.numberOfLines = 0
            label.textAlignment = .center
            label.text = "Trainkit could not protect its private training storage. Your training space is locked. Close and reopen the app to try again."
            view.addSubview(label)
            NSLayoutConstraint.activate([label.centerYAnchor.constraint(equalTo: view.centerYAnchor), label.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 28), label.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -28)])
            return
        }
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.userContentController.add(self, name: "trainkit")
        config.userContentController.addUserScript(WKUserScript(source: """
        window.__trainkitNative = true;
        (() => {
            let ready = false;
            const report = action => window.webkit.messageHandlers.trainkit.postMessage({id: 'launch-' + action, action});
            const observer = new MutationObserver(() => {
                if (!ready && document.getElementById('root')?.childElementCount) {
                    ready = true;
                    observer.disconnect();
                    report('interfaceReady');
                }
            });
            observer.observe(document, {childList: true, subtree: true});
            window.addEventListener('error', () => { if (!ready) report('interfaceFailed'); }, true);
        })();
        """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        webView = WKWebView(frame: .zero, configuration: config)
        webView.underPageBackgroundColor = brandBackground
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(webView)
        NSLayoutConstraint.activate([webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor), webView.bottomAnchor.constraint(equalTo: view.bottomAnchor), webView.leadingAnchor.constraint(equalTo: view.leadingAnchor), webView.trailingAnchor.constraint(equalTo: view.trailingAnchor)])
        launchPanel.axis = .vertical
        launchPanel.alignment = .center
        launchPanel.spacing = 18
        launchPanel.translatesAutoresizingMaskIntoConstraints = false
        launchLabel.font = .preferredFont(forTextStyle: .body)
        launchLabel.adjustsFontForContentSizeCategory = true
        launchLabel.numberOfLines = 0
        launchLabel.textAlignment = .center
        launchRetry.setTitle("Try again", for: .normal)
        launchRetry.titleLabel?.font = .preferredFont(forTextStyle: .headline)
        launchRetry.addTarget(self, action: #selector(retryLaunch), for: .touchUpInside)
        launchSpinner.color = brandPrimary
        launchLabel.textColor = brandPrimary
        launchRetry.tintColor = brandPrimary
        let launchMark = UIImageView(image: UIImage(named: "BrandMark"))
        launchMark.contentMode = .scaleAspectFit
        launchMark.clipsToBounds = true
        launchMark.layer.cornerRadius = 21
        launchMark.isAccessibilityElement = false
        launchMark.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            launchMark.widthAnchor.constraint(equalToConstant: 84),
            launchMark.heightAnchor.constraint(equalToConstant: 84)
        ])
        for item in [launchMark, launchSpinner, launchLabel, launchRetry] { launchPanel.addArrangedSubview(item) }
        view.addSubview(launchPanel)
        NSLayoutConstraint.activate([
            launchPanel.centerYAnchor.constraint(equalTo: view.safeAreaLayoutGuide.centerYAnchor),
            launchPanel.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 28),
            launchPanel.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -28),
            launchRetry.heightAnchor.constraint(greaterThanOrEqualToConstant: 48)
        ])
        NotificationCenter.default.addObserver(self, selector: #selector(accountChanged), name: .trainkitAccountChanged, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(healthSyncChanged), name: .trainkitHealthSyncChanged, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(coachingPushOpened), name: .trainkitCoachingPushOpened, object: nil)
        startLocalServer()
    }
    private func startLocalServer() {
        guard !sceneDisconnected else { return }
        showLaunchStatus("Opening Trainkit…", busy: true)
        server.start { [weak self] error in
            DispatchQueue.main.async {
                guard let self, !self.sceneDisconnected else { return }
                if let error {
                    self.launchLog.error("Local server failed: \((error as NSError).code)")
                    self.showLaunchStatus("Trainkit could not start its local training screen. Your saved data is preserved. Try again.", busy: false)
                } else { self.loadTrainingSpace() }
            }
        }
    }
    private func showLaunchStatus(_ message: String, busy: Bool) {
        launchPanel.isHidden = false
        webView.isHidden = true
        launchLabel.text = message
        launchRetry.isHidden = busy
        busy ? launchSpinner.startAnimating() : launchSpinner.stopAnimating()
    }
    private func loadTrainingSpace() {
        interfaceReady = false
        showLaunchStatus("Opening Trainkit…", busy: true)
        launchTimeout?.cancel()
        let timeout = DispatchWorkItem { [weak self] in
            guard let self, !self.sceneDisconnected, !self.interfaceReady else { return }
            self.launchLog.error("Training interface did not render before launch timeout")
            self.showLaunchStatus("Trainkit could not finish opening its training screen. Your saved data is preserved. Try again.", busy: false)
        }
        launchTimeout = timeout
        DispatchQueue.main.asyncAfter(deadline: .now() + 20, execute: timeout)
        webView.load(URLRequest(url: BundleServer.origin, cachePolicy: .reloadIgnoringLocalCacheData))
    }
    @objc private func retryLaunch() {
        automaticReloads = 0
        startLocalServer()
    }
    private func navigationFailed(_ error: Error) {
        let code = (error as NSError).code
        guard code != NSURLErrorCancelled else { return }
        launchTimeout?.cancel()
        launchLog.error("Bundled page navigation failed: \(code)")
        if automaticReloads == 0 && [NSURLErrorNetworkConnectionLost, NSURLErrorCannotConnectToHost].contains(code) {
            automaticReloads += 1
            loadTrainingSpace()
        } else {
            showLaunchStatus("Trainkit could not open its local training screen (code \(code)). Your saved data is preserved. Try again.", busy: false)
        }
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { navigationFailed(error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { navigationFailed(error) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        launchLog.error("Training web process terminated")
        if automaticReloads == 0 {
            automaticReloads += 1
            loadTrainingSpace()
        } else {
            launchTimeout?.cancel()
            showLaunchStatus("Trainkit’s training screen stopped. Your saved data is preserved. Try again.", busy: false)
        }
    }
    /// Foreground work follows the visible scene, rather than app-wide UI
    /// lifecycle notifications. HealthSync's process-wide observer stays alive.
    func sceneBecameActive() {
        guard !sceneDisconnected else { return }
        HealthSync.shared.foreground()
        dispatchEvent("trainkit-foreground")
        Task { await NativeAccount.shared.refresh() }
    }

    /// UIKit may discard a background scene and later reconnect it. Release
    /// the fixed-port listener and WebKit's retaining message handler, but
    /// never clear IndexedDB, website data, Keychain, or HealthKit state.
    func disconnectScene() {
        guard !sceneDisconnected else { return }
        sceneDisconnected = true
        launchTimeout?.cancel()
        launchTimeout = nil
        documentID = UUID()
        pendingRequests.removeAll()
        NotificationCenter.default.removeObserver(self)
        webView?.stopLoading()
        webView?.navigationDelegate = nil
        webView?.uiDelegate = nil
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "trainkit")
        server.stop()
    }
    @objc private func healthSyncChanged() { dispatchEvent("trainkit-health-sync") }
    @objc private func coachingPushOpened() { dispatchEvent("trainkit-coaching-push") }
    @objc private func accountChanged() {
        CoachingPush.shared.accountChanged()
        let account = NativeAccount.shared
        let identity: Any = account.userID.map { ["userId": $0, "sessionId": account.sessionID ?? ""] } ?? NSNull()
        dispatchEvent("trainkit-auth-state", detail: identity)
        if account.userID != nil { signInController?.dismiss(animated: true) }
    }
    private func dispatchEvent(_ name: String, detail: Any = NSNull()) {
        guard !sceneDisconnected, let url = webView?.url, BundleServer.isLocal(url) else { return }
        webView.callAsyncJavaScript("window.dispatchEvent(new CustomEvent(name, {detail}));", arguments: ["name": name, "detail": detail], in: nil, in: .page, completionHandler: nil)
    }
    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        documentID = UUID()
        pendingRequests.removeAll()
    }
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { decisionHandler(.cancel); return }
        if BundleServer.isLocal(url) { decisionHandler(.allow); return }
        if navigationAction.navigationType == .linkActivated && ["https", "mailto"].contains(url.scheme ?? "") { UIApplication.shared.open(url) }
        decisionHandler(.cancel)
    }
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        guard mayPresentDialog(from: frame) else { completionHandler(); return }
        let alert = UIAlertController(title: "Trainkit", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard mayPresentDialog(from: frame) else { completionHandler(false); return }
        let alert = UIAlertController(title: "Trainkit", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "Continue", style: .default) { _ in completionHandler(true) })
        alert.preferredAction = alert.actions.first
        present(alert, animated: true)
    }
    private func mayPresentDialog(from frame: WKFrameInfo) -> Bool {
        frame.isMainFrame && frame.request.url.map(BundleServer.isLocal) == true &&
            frame.securityOrigin.protocol == "http" && frame.securityOrigin.host == "127.0.0.1" && frame.securityOrigin.port == 43127 &&
            view.window != nil && presentedViewController == nil
    }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard !sceneDisconnected, message.webView === webView, message.frameInfo.isMainFrame,
              message.frameInfo.securityOrigin.protocol == "http", message.frameInfo.securityOrigin.host == "127.0.0.1", message.frameInfo.securityOrigin.port == 43127,
              let url = message.frameInfo.request.url, BundleServer.isLocal(url),
              let body = message.body as? [String: Any], let id = body["id"] as? String, !id.isEmpty, id.count <= 100,
              let action = body["action"] as? String, pendingRequests.count < 64, !pendingRequests.contains(id) else { return }
        let document = documentID
        pendingRequests.insert(id)
        let respond: (Any?, Error?) -> Void = { [weak self] result, error in self?.reply(id, document: document, result: result, error: error) }
        switch action {
        case "interfaceReady":
            interfaceReady = true
            launchTimeout?.cancel()
            launchSpinner.stopAnimating()
            launchPanel.isHidden = true
            webView.isHidden = false
            launchLog.notice("Training interface rendered")
            respond(true, nil)
        case "interfaceFailed":
            if !interfaceReady {
                launchTimeout?.cancel()
                launchLog.error("Bundled training script failed before rendering")
                showLaunchStatus("Trainkit could not load its training interface. Your saved data is preserved. Try again.", busy: false)
            }
            respond(true, nil)
        case "consumeCoachingPushOpen":
            respond(CoachingPush.shared.consumeOpen(), nil)
        case "getNativeSession":
            Task {
                do { respond(try await NativeAccount.shared.currentSession(), nil) }
                catch { respond(nil, CompanionError.message("Trainkit could not restore your account. Check your connection and try again.")) }
            }
        case "presentNativeSignIn":
            do {
                try NativeAccount.shared.requireConfiguration()
                guard signInController == nil, presentedViewController == nil else {
                    respond(nil, CompanionError.message("Close the current sheet before signing in.")); return
                }
                let controller = UIHostingController(rootView: NativeSignInView())
                controller.modalPresentationStyle = .formSheet
                signInController = controller
                present(controller, animated: true) { respond(true, nil) }
            } catch { respond(nil, error) }
        case "healthSyncStatus": respond(HealthSync.shared.status(), nil)
        case "nativeSignOut", "enableHealthSync", "disableHealthSync", "syncHealthNow", "deleteCloudHealth", "updateHealthWorkoutAccess":
            do {
                // Reject old-account requests before enqueuing any native work.
                let identity = try NativeAccount.shared.requireIdentity(body["payload"])
                Task {
                    do {
                        // The account may change after receipt but before this task
                        // starts; never reinterpret the old action for a new user.
                        try NativeAccount.shared.requireCurrent(identity)
                        let result: Any
                        switch action {
                        case "nativeSignOut":
                            await CoachingPush.shared.revokeBeforeSignOut(identity)
                            try NativeAccount.shared.requireCurrent(identity)
                            try await NativeAccount.shared.signOut(); result = true
                        case "enableHealthSync": result = try await HealthSync.shared.enable()
                        case "disableHealthSync": result = try await HealthSync.shared.disable()
                        case "syncHealthNow": result = try await HealthSync.shared.syncNow()
                        case "updateHealthWorkoutAccess": result = try await HealthSync.shared.updateWorkoutAccess()
                        default: result = try await HealthSync.shared.deleteCloudHealth()
                        }
                        respond(result, nil)
                    } catch { respond(nil, error) }
                }
            } catch { respond(nil, error) }
        case "coachingPushStatus", "coachingPushToken", "confirmCoachingPush", "disableCoachingPush":
            do {
                let identity = try NativeAccount.shared.requireIdentity(body["payload"])
                let payload = body["payload"] as? [String: Any] ?? [:]
                Task {
                    do {
                        try NativeAccount.shared.requireCurrent(identity)
                        let result: [String: Any]
                        switch action {
                        case "coachingPushStatus":
                            result = try await CoachingPush.shared.status(identity)
                        case "coachingPushToken":
                            let token = try await CoachingPush.shared.token(identity, explicit: payload["explicit"] as? Bool == true)
                            result = ["token": token]
                        case "confirmCoachingPush":
                            guard let registrationId = payload["registrationId"] as? String else { throw CompanionError.message("Missing notification registration.") }
                            try CoachingPush.shared.confirm(identity, id: registrationId)
                            result = ["confirmed": true]
                        default:
                            CoachingPush.shared.disableLocal()
                            result = ["disabled": true]
                        }
                        try NativeAccount.shared.requireCurrent(identity)
                        respond(AccountTrackReply(identity: identity, payload: result), nil)
                    } catch { respond(nil, error) }
                }
            } catch { respond(nil, error) }
        case "configureHealthDetails", "updateHealthDetailSuppression":
            do {
                let identity = try NativeAccount.shared.requireIdentity(body["payload"])
                guard let payload = body["payload"] as? [String: Any],
                      let ids = payload["suppressedIds"] as? [String] else { throw CompanionError.message("Invalid workout detail settings.") }
                Task {
                    do {
                        try NativeAccount.shared.requireCurrent(identity)
                        if action == "updateHealthDetailSuppression" {
                            try HealthSync.shared.updateDetailSuppression(Set(ids))
                            respond(AccountTrackReply(identity: identity, payload: ["updated": true]), nil)
                        } else {
                            guard let enabled = payload["enabled"] as? Bool,
                                  let route = payload["includeRoute"] as? Bool, let days = payload["historyDays"] as? Int else {
                                throw CompanionError.message("Choose detailed workout sync settings first.")
                            }
                            let status = try await HealthSync.shared.configureDetails(enabled: enabled, epoch: payload["epoch"] as? String,
                                consentId: payload["consentId"] as? String, includeRoute: route, historyDays: days, suppressedIds: Set(ids))
                            try NativeAccount.shared.requireCurrent(identity)
                            respond(AccountTrackReply(identity: identity, payload: status), nil)
                        }
                    } catch { respond(nil, error) }
                }
            } catch { respond(nil, error) }
        case "authorizeWorkoutDetails":
            do {
                let identity = try NativeAccount.shared.requireIdentity(body["payload"])
                guard let payload = body["payload"] as? [String: Any], let includeRoute = payload["includeRoute"] as? Bool else {
                    throw CompanionError.message("Choose the workout detail permissions first.")
                }
                Task {
                    do {
                        try await health.authorizeWorkoutDetails(includeRoute: includeRoute) {
                            try NativeAccount.shared.requireCurrent(identity)
                        }
                        respond(AccountTrackReply(identity: identity, payload: ["requested": true]), nil)
                    } catch { respond(nil, error) }
                }
            } catch { respond(nil, error) }
        case "readWorkoutTrack":
            do {
                let identity = try NativeAccount.shared.requireIdentity(body["payload"])
                guard let payload = body["payload"] as? [String: Any],
                      let raw = payload["workoutId"] as? String, raw.hasPrefix("healthkit-"),
                      let uuid = UUID(uuidString: String(raw.dropFirst(10))),
                      let includeRoute = payload["includeRoute"] as? Bool else {
                    throw CompanionError.message("Choose one synced Apple Health workout.")
                }
                Task {
                    do {
                        let track = try await health.readWorkoutTrack(id: uuid, includeRoute: includeRoute, requestAccess: (payload["requestAccess"] as? Bool) ?? true) {
                            try NativeAccount.shared.requireCurrent(identity)
                        }
                        try NativeAccount.shared.requireCurrent(identity)
                        respond(AccountTrackReply(identity: identity, payload: track), nil)
                    } catch { respond(nil, error) }
                }
            } catch { respond(nil, error) }
        case "authorize": health.authorize { error in respond(true, error) }
        case "readHealth": health.read { result, error in respond(result, error) }
        case "listCalendars": calendars.list { result, error in respond(result, error) }
        case "readBusyCalendar", "exportPlannedCalendar":
            guard let payload = body["payload"] as? [String:Any] else { respond(nil, CompanionError.message("Missing calendar request details.")); return }
            if action == "readBusyCalendar" { calendars.read(payload) { result, error in respond(result, error) } }
            else { calendars.export(payload) { result, error in respond(result, error) } }
        case "shareBackup":
            guard let payload = body["payload"] as? [String:Any], let text = payload["text"] as? String, text.utf8.count <= 70 * 1024 * 1024,
                  let data = text.data(using: .utf8), let envelope = try? JSONSerialization.jsonObject(with: data) as? [String:Any], envelope["format"] as? String == "trainkit-encrypted" else {
                respond(nil, CompanionError.message("Only encrypted Trainkit backups can be shared.")); return
            }
            do {
                let folder = FileManager.default.temporaryDirectory.appendingPathComponent("Trainkit-\(UUID().uuidString)", isDirectory: true)
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                let file = folder.appendingPathComponent("trainkit.encrypted.json")
                try data.write(to: file, options: [.atomic, .completeFileProtection])
                let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
                sheet.popoverPresentationController?.sourceView = view
                sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
                sheet.completionWithItemsHandler = { _, completed, _, error in
                    try? FileManager.default.removeItem(at: folder)
                    respond(completed, error)
                }
                present(sheet, animated: true)
            } catch { respond(nil, error) }
        default: respond(nil, CompanionError.message("Unsupported native operation."))
        }
    }
    private func reply(_ id: String, document: UUID, result: Any?, error: Error?) {
        DispatchQueue.main.async { [weak self] in
            guard let self, !self.sceneDisconnected, self.documentID == document, self.pendingRequests.remove(id) != nil,
                  let url = self.webView.url, BundleServer.isLocal(url) else { return }
            let resolvedResult: Any
            if let session = result as? NativeSession {
                // Sign-out/account switching may have occurred between token
                // retrieval and this queued delivery to the current document.
                resolvedResult = NativeAccount.shared.userID == session.userId && NativeAccount.shared.sessionID == session.sessionId ? session.bridgeValue : NSNull()
            } else if let track = result as? AccountTrackReply {
                resolvedResult = track.identity.matches(userId: NativeAccount.shared.userID, sessionId: NativeAccount.shared.sessionID) ? track.payload : NSNull()
            } else { resolvedResult = result ?? NSNull() }
            self.webView.callAsyncJavaScript("window.__trainkitResolve?.(id, result, error);", arguments: ["id": id, "result": resolvedResult, "error": error?.localizedDescription ?? NSNull()], in: nil, in: .page, completionHandler: nil)
        }
    }
}
private struct AccountTrackReply {
    let identity: NativeAccountIdentity
    let payload: [String: Any]
}
enum CompanionError: LocalizedError {
    case message(String)
    var errorDescription: String? { if case let .message(message) = self { return message }; return nil }
}


extension Notification.Name {
    static let trainkitCoachingPushOpened = Notification.Name("trainkit.coaching-push.opened")
}

/// Permission is device/session-specific. Do not persist the APNs token: ask
/// the OS for its current token after launch or a foreground refresh.
@MainActor
final class CoachingPush: NSObject, UNUserNotificationCenterDelegate {
    static let shared = CoachingPush()
    private let preference = "trainkit.coaching-push.registration-v1"
    private var pending: CheckedContinuation<String, Error>?
    private var timeout: Task<Void, Never>?
    private var requestID: UUID?
    // A notification can launch the process before its scene or authenticated
    // web interface exists. Keep only an in-memory, content-free route signal.
    private var pendingOpen = false
    private var lastOpenedNotification: String?
    var available: Bool { Bundle.main.object(forInfoDictionaryKey: "TrainkitPushEnabled") as? Bool == true }

    func start() {
        UNUserNotificationCenter.current().delegate = self
    }

    private var saved: [String: String]? {
        UserDefaults.standard.dictionary(forKey: preference) as? [String: String]
    }
    private func registration(_ identity: NativeAccountIdentity) -> String? {
        guard let saved, saved["userId"] == identity.userId, saved["sessionId"] == identity.sessionId else { return nil }
        return saved["registrationId"]
    }
    private func allowed(_ value: UNAuthorizationStatus) -> Bool {
        value == .authorized || value == .provisional || value == .ephemeral
    }
    func status(_ identity: NativeAccountIdentity) async throws -> [String: Any] {
        try NativeAccount.shared.requireCurrent(identity)
        let settings = await UNUserNotificationCenter.current().notificationSettings()
        try NativeAccount.shared.requireCurrent(identity)
        return ["available": available, "authorized": allowed(settings.authorizationStatus),
                "canRequest": settings.authorizationStatus == .notDetermined,
                "registrationId": registration(identity).map { $0 as Any } ?? NSNull()]
    }
    func token(_ identity: NativeAccountIdentity, explicit: Bool) async throws -> String {
        try NativeAccount.shared.requireCurrent(identity)
        guard available else { throw CompanionError.message("This build is not signed for push notifications.") }
        guard explicit || registration(identity) != nil else { throw CompanionError.message("Enable notifications explicitly first.") }
        let center = UNUserNotificationCenter.current()
        let settings = await center.notificationSettings()
        try NativeAccount.shared.requireCurrent(identity)
        if settings.authorizationStatus == .notDetermined && explicit {
            guard try await center.requestAuthorization(options: [.alert, .sound, .badge]) else {
                throw CompanionError.message("Notifications are not permitted. You can change this in iOS Settings.")
            }
        } else if !allowed(settings.authorizationStatus) {
            throw CompanionError.message("Notifications are not permitted. You can change this in iOS Settings.")
        }
        try NativeAccount.shared.requireCurrent(identity)
        guard pending == nil else { throw CompanionError.message("Notification registration is already in progress.") }
        let id = UUID()
        requestID = id
        let token = try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<String, Error>) in
            pending = continuation
            timeout = Task { @MainActor [weak self] in
                try? await Task.sleep(nanoseconds: 20_000_000_000)
                guard !Task.isCancelled, let self, self.requestID == id else { return }
                self.finish(.failure(CompanionError.message("Apple notification registration timed out. Retry when connected.")))
            }
            UIApplication.shared.registerForRemoteNotifications()
        }
        try NativeAccount.shared.requireCurrent(identity)
        return token
    }
    func registered(_ data: Data) {
        guard pending != nil else { return }
        finish(.success(data.map { String(format: "%02x", $0) }.joined()))
    }
    func registrationFailed() {
        finish(.failure(CompanionError.message("Apple could not register this device for notifications.")))
    }
    private func finish(_ result: Result<String, Error>) {
        timeout?.cancel(); timeout = nil; requestID = nil
        let continuation = pending; pending = nil
        continuation?.resume(with: result)
    }
    func confirm(_ identity: NativeAccountIdentity, id: String) throws {
        try NativeAccount.shared.requireCurrent(identity)
        guard available, UUID(uuidString: id) != nil else { throw CompanionError.message("Invalid notification registration.") }
        UserDefaults.standard.set(["userId": identity.userId, "sessionId": identity.sessionId, "registrationId": id], forKey: preference)
    }
    func disableLocal() {
        pendingOpen = false
        lastOpenedNotification = nil
        UserDefaults.standard.removeObject(forKey: preference)
        finish(.failure(CompanionError.message("Notification registration stopped.")))
        if available { UIApplication.shared.unregisterForRemoteNotifications() }
        UNUserNotificationCenter.current().removeAllDeliveredNotifications()
    }
    func accountChanged() {
        guard let saved, NativeAccount.shared.isReady else { return }
        if saved["userId"] != NativeAccount.shared.userID || saved["sessionId"] != NativeAccount.shared.sessionID {
            disableLocal()
        }
    }
    /// The verified session is still available here. Try remote revocation
    /// before native sign-out, but do not strand the user if offline.
    func revokeBeforeSignOut(_ identity: NativeAccountIdentity) async {
        let canRevoke = available || registration(identity) != nil
        disableLocal()
        guard canRevoke else { return }
        do {
            try NativeAccount.shared.requireCurrent(identity)
            guard let session = try await NativeAccount.shared.currentSession(),
                  identity.matches(userId: session.userId, sessionId: session.sessionId),
                  let url = URL(string: "https://trainkit.dev/api/coaching-push") else { return }
            var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 6)
            request.httpMethod = "DELETE"
            request.setValue("Bearer " + session.token, forHTTPHeaderField: "Authorization")
            _ = try await URLSession.shared.data(for: request)
        } catch { /* Session checks and the server lease provide an additional fence. */ }
    }
    func recordOpen(action: String, identifier: String, deliveredAt: Date) {
        guard action == UNNotificationDefaultActionIdentifier, saved != nil else { return }
        // UIKit may supply the same response through scene connection and the
        // notification delegate. Do not route twice; the delivery date also
        // distinguishes successive alerts that reuse an identifier.
        let key = "\(identifier):\(deliveredAt.timeIntervalSinceReferenceDate)"
        guard lastOpenedNotification != key else { return }
        lastOpenedNotification = key
        pendingOpen = true
        NotificationCenter.default.post(name: .trainkitCoachingPushOpened, object: nil)
    }

    func consumeOpen() -> Bool {
        guard pendingOpen else { return false }
        pendingOpen = false
        guard let saved,
              saved["userId"] == NativeAccount.shared.userID,
              saved["sessionId"] == NativeAccount.shared.sessionID else { return false }
        return true
    }

    // Use the Objective-C completion-handler forms explicitly. The async
    // delegate bridge can invoke UIKit's completion off the main thread even
    // when the method body uses MainActor.run, crashing on a notification tap.
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping @Sendable (UNNotificationPresentationOptions) -> Void) {
        DispatchQueue.main.async {
            guard let saved = self.saved,
                  saved["userId"] == NativeAccount.shared.userID,
                  saved["sessionId"] == NativeAccount.shared.sessionID else {
                completionHandler([])
                return
            }
            completionHandler([.banner, .list, .sound])
        }
    }
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping @Sendable () -> Void) {
        let action = response.actionIdentifier
        let identifier = response.notification.request.identifier
        let deliveredAt = response.notification.date
        DispatchQueue.main.async {
            self.recordOpen(action: action, identifier: identifier, deliveredAt: deliveredAt)
            completionHandler()
        }
    }
}
