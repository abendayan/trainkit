"""SDK-gate regressions; synthetic metadata only, no signing assets."""
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from check_release_sdk import check_toolchain, check_plist, check_executable, check_push_configuration


def info(**changes):
    return {
        "CFBundleIdentifier": "app.trainkit.companion",
        "DTPlatformName": "iphoneos",
        "DTSDKName": "iphoneos27.2",
        "MinimumOSVersion": "17.0",
        "UILaunchScreen": {},
        "UIApplicationSceneManifest": {
            "UIApplicationSupportsMultipleScenes": False,
            "UISceneConfigurations": {
                "UIWindowSceneSessionRoleApplication": [{
                    "UISceneConfigurationName": "Trainkit",
                    "UISceneClassName": "UIWindowScene",
                    "UISceneDelegateClassName": "Trainkit.SceneDelegate",
                }],
            },
        },
        "CFBundleExecutable": "Trainkit",
        **changes,
    }


def macho(platform="IOS", sdk="27.2", minos="17.0"):
    return (
        "Load command 9\n      cmd LC_BUILD_VERSION\n  cmdsize 32\n"
        f" platform {platform}\n    minos {minos}\n      sdk {sdk}\n"
        "   ntools 1\n     tool LD\n  version 1234.5\n"
    )


class ReleaseSDKTests(unittest.TestCase):
    def test_requires_signed_production_push(self):
        entitlements = {
            "aps-environment": "production",
            "application-identifier": "B39Q295P7G.app.trainkit.companion",
            "get-task-allow": False,
        }
        profile = {"TeamIdentifier": ["B39Q295P7G"], "Entitlements": entitlements.copy()}
        enabled = info(TrainkitPushEnabled=True)
        check_push_configuration(enabled, entitlements, profile)
        for flag in (None, False, "true"):
            with self.subTest(flag=flag), self.assertRaisesRegex(ValueError, "enable native push"):
                check_push_configuration(info(TrainkitPushEnabled=flag), entitlements, profile)
        for changes in (
            {"aps-environment": None}, {"aps-environment": "development"},
            {"application-identifier": "B39Q295P7G.other.app"}, {"get-task-allow": True},
        ):
            with self.subTest(signature=changes), self.assertRaises(ValueError):
                check_push_configuration(enabled, {**entitlements, **changes}, profile)
            with self.subTest(profile=changes), self.assertRaises(ValueError):
                check_push_configuration(enabled, entitlements, {**profile, "Entitlements": {**entitlements, **changes}})
        with self.assertRaisesRegex(ValueError, "different team"):
            check_push_configuration(enabled, entitlements, {**profile, "TeamIdentifier": ["OTHERTEAM1"]})

    def test_toolchain(self):
        self.assertEqual(check_toolchain("Xcode 27.2\nBuild version 27B52\n", "27.2\n"), ("27.2", "27.2"))
        self.assertEqual(check_toolchain("Xcode 28\n", "28.0"), ("28", "28.0"))
        for xcode, sdk in (("Xcode 26.3", "26.2"), ("Xcode 27.2", "26.2"), ("unknown", "27.2"), ("Xcode 27.2", "")):
            with self.subTest(xcode=xcode, sdk=sdk), self.assertRaises(ValueError):
                check_toolchain(xcode, sdk)

    def test_export_metadata(self):
        self.assertEqual(check_plist(info()), ("27.2", "Trainkit"))
        for changes in (
            {"DTSDKName": "iphoneos26.2"}, {"DTSDKName": None},
            {"DTSDKName": "iphonesimulator27.2"}, {"DTPlatformName": "iphonesimulator"},
            {"MinimumOSVersion": "27.0"}, {"CFBundleIdentifier": "other"},
        ):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                check_plist(info(**changes))
        missing_launch = info()
        del missing_launch["UILaunchScreen"]
        with self.assertRaises(ValueError):
            check_plist(missing_launch)

    def test_requires_scene_manifest_for_ios_27(self):
        missing = info()
        del missing["UIApplicationSceneManifest"]
        with self.assertRaisesRegex(ValueError, "UIScene"):
            check_plist(missing)
        for manifest in (None, {}, {"UIApplicationSupportsMultipleScenes": True}, {
            "UIApplicationSupportsMultipleScenes": False,
            "UISceneConfigurations": {"UIWindowSceneSessionRoleApplication": []}
        }):
            with self.subTest(manifest=manifest), self.assertRaises(ValueError):
                check_plist(info(UIApplicationSceneManifest=manifest))
        wrong = info()
        wrong["UIApplicationSceneManifest"]["UISceneConfigurations"]["UIWindowSceneSessionRoleApplication"][0]["UISceneDelegateClassName"] = "Trainkit.AppDelegate"
        with self.assertRaisesRegex(ValueError, "scene delegate"):
            check_plist(wrong)

    def test_executable_sdk(self):
        self.assertEqual(check_executable(macho()), ["27.2"])
        self.assertEqual(check_executable(macho(platform="2", sdk="28.0")), ["28.0"])
        for output in ("", macho(sdk="26.2"), macho(platform="IOSSIMULATOR"), macho(minos="27.0"),
                       macho() + macho(sdk="26.2"), macho() + "cmd LC_VERSION_MIN_IPHONEOS\n"):
            with self.subTest(output=output), self.assertRaises(ValueError):
                check_executable(output)


if __name__ == "__main__":
    unittest.main()
