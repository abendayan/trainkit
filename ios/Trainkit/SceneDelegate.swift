import UIKit
import OSLog
import UserNotifications

/// iOS 27 requires scene-based UIKit lifecycle for apps linked against its SDK.
/// Keep the app single-window so its persistent loopback web origin and account
/// state cannot be opened by two competing UI instances.
@MainActor
final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private let log = Logger(subsystem: "app.trainkit.companion", category: "Launch")

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        window.rootViewController = CompanionViewController()
        self.window = window
        window.makeKeyAndVisible()
        log.notice("Training window scene connected")
        // A cold notification launch can arrive through the scene rather
        // than an already connected notification delegate observer.
        if let response = connectionOptions.notificationResponse {
            CoachingPush.shared.recordOpen(action: response.actionIdentifier,
                identifier: response.notification.request.identifier,
                deliveredAt: response.notification.date)
        }
        // Clerk callback URLs can launch a new scene as well as arrive in an
        // existing one. Preserve the same scheme/host validation as before.
        for context in connectionOptions.urlContexts {
            _ = AppDelegate.handleAuthCallback(context.url)
        }
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        (window?.rootViewController as? CompanionViewController)?.sceneBecameActive()
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        for context in URLContexts {
            _ = AppDelegate.handleAuthCallback(context.url)
        }
    }

    func sceneDidDisconnect(_ scene: UIScene) {
        (window?.rootViewController as? CompanionViewController)?.disconnectScene()
        window?.rootViewController = nil
        window = nil
    }
}
