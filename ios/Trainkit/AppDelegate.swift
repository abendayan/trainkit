import UIKit
import WebKit
import SwiftUI
import ClerkKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        NativeAccount.shared.configure()
        HealthSync.shared.start()
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = CompanionViewController()
        self.window = window
        window.makeKeyAndVisible()
        return true
    }
    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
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
    override func viewDidLoad() {
        super.viewDidLoad()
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
        config.userContentController.addUserScript(WKUserScript(source: "window.__trainkitNative = true;", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(webView)
        NSLayoutConstraint.activate([webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor), webView.bottomAnchor.constraint(equalTo: view.bottomAnchor), webView.leadingAnchor.constraint(equalTo: view.leadingAnchor), webView.trailingAnchor.constraint(equalTo: view.trailingAnchor)])
        NotificationCenter.default.addObserver(self, selector: #selector(resume), name: UIApplication.didBecomeActiveNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(accountChanged), name: .trainkitAccountChanged, object: nil)
        server.start { [weak self] error in
            DispatchQueue.main.async {
                guard let self else { return }
                if let error {
                    let label = UILabel(frame: self.view.bounds)
                    label.numberOfLines = 0
                    label.textAlignment = .center
                    label.text = "Trainkit could not start its private local app server. Close and reopen the app.\n\(error.localizedDescription)"
                    self.view.addSubview(label)
                } else { self.webView.load(URLRequest(url: BundleServer.origin)) }
            }
        }
    }
    @objc private func resume() {
        dispatchEvent("trainkit-foreground")
        HealthSync.shared.foreground()
        Task { await NativeAccount.shared.refresh() }
    }
    @objc private func accountChanged() {
        let account = NativeAccount.shared
        let identity: Any = account.userID.map { ["userId": $0, "sessionId": account.sessionID ?? ""] } ?? NSNull()
        dispatchEvent("trainkit-auth-state", detail: identity)
        if account.userID != nil { signInController?.dismiss(animated: true) }
    }
    private func dispatchEvent(_ name: String, detail: Any = NSNull()) {
        guard let url = webView?.url, BundleServer.isLocal(url) else { return }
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
        guard message.webView === webView, message.frameInfo.isMainFrame,
              message.frameInfo.securityOrigin.protocol == "http", message.frameInfo.securityOrigin.host == "127.0.0.1", message.frameInfo.securityOrigin.port == 43127,
              let url = message.frameInfo.request.url, BundleServer.isLocal(url),
              let body = message.body as? [String: Any], let id = body["id"] as? String, !id.isEmpty, id.count <= 100,
              let action = body["action"] as? String, pendingRequests.count < 64, !pendingRequests.contains(id) else { return }
        let document = documentID
        pendingRequests.insert(id)
        let respond: (Any?, Error?) -> Void = { [weak self] result, error in self?.reply(id, document: document, result: result, error: error) }
        switch action {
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
        case "nativeSignOut", "enableHealthSync", "disableHealthSync", "syncHealthNow", "deleteCloudHealth":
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
                        case "nativeSignOut": try await NativeAccount.shared.signOut(); result = true
                        case "enableHealthSync": result = try await HealthSync.shared.enable()
                        case "disableHealthSync": result = try await HealthSync.shared.disable()
                        case "syncHealthNow": result = try await HealthSync.shared.syncNow()
                        default: result = try await HealthSync.shared.deleteCloudHealth()
                        }
                        respond(result, nil)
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
            guard let self, self.documentID == document, self.pendingRequests.remove(id) != nil,
                  let url = self.webView.url, BundleServer.isLocal(url) else { return }
            let resolvedResult: Any
            if let session = result as? NativeSession {
                // Sign-out/account switching may have occurred between token
                // retrieval and this queued delivery to the current document.
                resolvedResult = NativeAccount.shared.userID == session.userId && NativeAccount.shared.sessionID == session.sessionId ? session.bridgeValue : NSNull()
            } else { resolvedResult = result ?? NSNull() }
            self.webView.callAsyncJavaScript("window.__trainkitResolve?.(id, result, error);", arguments: ["id": id, "result": resolvedResult, "error": error?.localizedDescription ?? NSNull()], in: nil, in: .page, completionHandler: nil)
        }
    }
}
enum CompanionError: LocalizedError {
    case message(String)
    var errorDescription: String? { if case let .message(message) = self { return message }; return nil }
}
