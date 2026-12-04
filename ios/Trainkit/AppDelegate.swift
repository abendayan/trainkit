import UIKit
import WebKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = CompanionViewController()
        self.window = window
        window.makeKeyAndVisible()
        return true
    }
}

final class CompanionViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate {
    private let server = BundleServer()
    private let health = HealthReader()
    private let calendars = CalendarService()
    private var webView: WKWebView!
    private var shareURL: URL?
    override func viewDidLoad() {
        super.viewDidLoad()
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.userContentController.add(self, name: "trainkit")
        config.userContentController.addUserScript(WKUserScript(source: "window.__trainkitNative = true;", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(webView)
        NSLayoutConstraint.activate([webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor), webView.bottomAnchor.constraint(equalTo: view.bottomAnchor), webView.leadingAnchor.constraint(equalTo: view.leadingAnchor), webView.trailingAnchor.constraint(equalTo: view.trailingAnchor)])
        NotificationCenter.default.addObserver(self, selector: #selector(resume), name: UIApplication.didBecomeActiveNotification, object: nil)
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
    @objc private func resume() { webView?.evaluateJavaScript("window.dispatchEvent(new Event('trainkit-foreground'))", completionHandler: nil) }
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { decisionHandler(.cancel); return }
        if BundleServer.isLocal(url) { decisionHandler(.allow); return }
        if navigationAction.navigationType == .linkActivated && ["https", "mailto"].contains(url.scheme ?? "") { UIApplication.shared.open(url) }
        decisionHandler(.cancel)
    }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let url = message.frameInfo.request.url, BundleServer.isLocal(url), let body = message.body as? [String: Any], let id = body["id"] as? String, id.count <= 100, let action = body["action"] as? String else { return }
        switch action {
        case "authorize": health.authorize { [weak self] error in self?.reply(id, result: true, error: error) }
        case "readHealth": health.read { [weak self] result, error in self?.reply(id, result: result, error: error) }
        case "listCalendars": calendars.list { [weak self] result, error in self?.reply(id, result: result, error: error) }
        case "readBusyCalendar", "exportPlannedCalendar":
            guard let payload = body["payload"] as? [String:Any] else { reply(id, result:nil, error:CompanionError.message("Missing calendar request details.")); return }
            if action == "readBusyCalendar" { calendars.read(payload) { [weak self] result, error in self?.reply(id,result:result,error:error) } }
            else { calendars.export(payload) { [weak self] result, error in self?.reply(id,result:result,error:error) } }
        case "shareBackup":
            guard let payload = body["payload"] as? [String:Any], let text = payload["text"] as? String, text.utf8.count <= 70 * 1024 * 1024,
                  let data = text.data(using: .utf8), let envelope = try? JSONSerialization.jsonObject(with: data) as? [String:Any], envelope["format"] as? String == "trainkit-encrypted" else {
                reply(id, result: nil, error: CompanionError.message("Only encrypted Trainkit backups can be shared.")); return
            }
            do {
                let folder = FileManager.default.temporaryDirectory.appendingPathComponent("Trainkit-\(UUID().uuidString)", isDirectory: true)
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                let file = folder.appendingPathComponent("trainkit.encrypted.json")
                try data.write(to: file, options: [.atomic, .completeFileProtection])
                let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
                sheet.popoverPresentationController?.sourceView = view
                sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
                sheet.completionWithItemsHandler = { [weak self] _, completed, _, error in
                    try? FileManager.default.removeItem(at: folder)
                    self?.reply(id, result: completed, error: error)
                }
                present(sheet, animated: true)
            } catch { reply(id, result: nil, error: error) }
        default: reply(id, result: nil, error: CompanionError.message("Unsupported native operation."))
        }
    }
    private func reply(_ id: String, result: Any?, error: Error?) {
        DispatchQueue.main.async { [weak self] in
            let arguments: [Any] = [id, result ?? NSNull(), error?.localizedDescription ?? NSNull()]
            guard let data = try? JSONSerialization.data(withJSONObject: arguments, options: [.fragmentsAllowed]), let json = String(data: data, encoding: .utf8) else { return }
            self?.webView.evaluateJavaScript("window.__trainkitResolve?.(...\(json))", completionHandler: nil)
        }
    }
}
enum CompanionError: LocalizedError {
    case message(String)
    var errorDescription: String? { if case let .message(message) = self { return message }; return nil }
}
