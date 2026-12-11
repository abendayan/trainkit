"""Source-level regression guard for the ObjC notification completion bridge.

Runtime notification taps still require a physical-device or interactive
simulator check; a normal app launch cannot exercise UIKit's tap completion.
"""
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
DELEGATE = (ROOT / "Trainkit" / "AppDelegate.swift").read_text()
SCENE = (ROOT / "Trainkit" / "SceneDelegate.swift").read_text()


class NotificationDelegateTests(unittest.TestCase):
    def test_callbacks_complete_on_main_queue(self):
        for argument in ("willPresent notification:", "didReceive response:"):
            with self.subTest(argument=argument):
                pattern = r"nonisolated func userNotificationCenter\([^\n]*" + re.escape(argument) + r"[^\n]*\{\n"
                matches = list(re.finditer(pattern, DELEGATE))
                self.assertEqual(len(matches), 1)
                header = matches[0].group()
                self.assertIn("withCompletionHandler completionHandler:", header)
                self.assertNotIn(" async", header)
                body = DELEGATE[matches[0].end():].split("\n    }", 1)[0]
                queue = body.index("DispatchQueue.main.async {")
                completions = [match.start() for match in re.finditer(r"completionHandler\(", body)]
                self.assertTrue(completions)
                self.assertTrue(all(index > queue for index in completions))

    def test_cold_launch_uses_pending_signal(self):
        self.assertIn("connectionOptions.notificationResponse", SCENE)
        self.assertIn("CoachingPush.shared.recordOpen(", SCENE)
        self.assertIn("pendingOpen = true", DELEGATE)
        self.assertIn('case "consumeCoachingPushOpen":', DELEGATE)
        self.assertIn("CoachingPush.shared.consumeOpen()", DELEGATE)


if __name__ == "__main__":
    unittest.main()
