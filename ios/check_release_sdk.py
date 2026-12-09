"""Fail closed if the actual release SDK is too old for App Store Connect."""
import argparse
import pathlib
import plistlib
import re
import subprocess
import tempfile
import zipfile

MINIMUM_SDK_MAJOR = 27
DEPLOYMENT_TARGET = (17, 0)
BUNDLE_ID = "app.trainkit.companion"
TEAM_ID = "B39Q295P7G"
APP_PATH = "Payload/Trainkit.app"


def version(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d+(?:\.\d+){0,2}", value):
        raise ValueError(f"Invalid version: {value!r}")
    numbers = tuple(map(int, value.split(".")))
    return numbers + (0,) * (3 - len(numbers))


def require_sdk(value):
    if version(value)[0] < MINIMUM_SDK_MAJOR:
        raise ValueError(f"iOS SDK {value} is too old; require {MINIMUM_SDK_MAJOR} or newer.")
    return value


def check_toolchain(xcode_output, sdk_output):
    match = re.search(r"^Xcode (\d+(?:\.\d+){0,2})\s*$", xcode_output, re.MULTILINE)
    if not match or version(match.group(1))[0] < MINIMUM_SDK_MAJOR:
        raise ValueError("Select Xcode 27 or later; the current Xcode is unsupported.")
    return match.group(1), require_sdk(sdk_output.strip())


def check_plist(info):
    if info.get("CFBundleIdentifier") != BUNDLE_ID:
        raise ValueError("Unexpected app bundle identifier.")
    if info.get("DTPlatformName") != "iphoneos":
        raise ValueError("Release must target iPhoneOS, not the simulator.")
    sdk = info.get("DTSDKName")
    if not isinstance(sdk, str) or not sdk.startswith("iphoneos"):
        raise ValueError("Missing iPhoneOS SDK in exported app Info.plist.")
    sdk = require_sdk(sdk[len("iphoneos"):])
    if version(info.get("MinimumOSVersion")) != (*DEPLOYMENT_TARGET, 0):
        raise ValueError("Minimum iOS version changed unexpectedly; retain iOS 17.0.")
    if not any(key in info for key in (
        "UILaunchScreen", "UILaunchScreens", "UILaunchStoryboardName", "UILaunchStoryboards"
    )):
        raise ValueError("The exported app is missing the required launch-screen declaration.")
    check_scene_manifest(info)
    executable = info.get("CFBundleExecutable")
    if executable != "Trainkit":
        raise ValueError("Unexpected main executable in exported app.")
    return sdk, executable


def check_scene_manifest(info):
    manifest = info.get("UIApplicationSceneManifest")
    if not isinstance(manifest, dict) or manifest.get("UIApplicationSupportsMultipleScenes") is not False:
        raise ValueError("The exported app must adopt the single-window UIScene lifecycle.")
    configurations = manifest.get("UISceneConfigurations")
    scenes = configurations.get("UIWindowSceneSessionRoleApplication") if isinstance(configurations, dict) else None
    if not isinstance(scenes, list) or len(scenes) != 1 or not isinstance(scenes[0], dict):
        raise ValueError("Missing main application window scene configuration.")
    scene = scenes[0]
    if (scene.get("UISceneConfigurationName") != "Trainkit"
            or scene.get("UISceneClassName") != "UIWindowScene"
            or scene.get("UISceneDelegateClassName") != "Trainkit.SceneDelegate"):
        raise ValueError("Missing or incorrect Trainkit window scene delegate.")


def check_push_configuration(info, signed, profile):
    if info.get("TrainkitPushEnabled") is not True:
        raise ValueError("The exported app must enable native push notifications.")
    expected = f"{TEAM_ID}.{BUNDLE_ID}"
    if profile.get("TeamIdentifier") != [TEAM_ID]:
        raise ValueError("The push provisioning profile belongs to a different team.")
    for source, entitlements in (("signature", signed), ("profile", profile.get("Entitlements", {}))):
        if entitlements.get("aps-environment") != "production":
            raise ValueError(f"The exported app {source} must support production APNs.")
        if entitlements.get("application-identifier") != expected:
            raise ValueError(f"The exported app {source} belongs to a different app.")
        if entitlements.get("get-task-allow"):
            raise ValueError(f"The exported app {source} allows development debugging.")


def check_executable(output):
    # vtool prints LC_BUILD_VERSION for each Mach-O slice. Require each
    # reported slice to be an iOS device binary with SDK >= 27.
    records = re.split(r"(?m)^\s*cmd\s+LC_BUILD_VERSION\s*$", output)[1:]
    if not records:
        raise ValueError("No LC_BUILD_VERSION found in the exported executable.")
    sdks = []
    for record in records:
        platform = re.search(r"(?m)^\s*platform\s+(\S+)\s*$", record)
        sdk = re.search(r"(?m)^\s*sdk\s+(\S+)\s*$", record)
        minos = re.search(r"(?m)^\s*minos\s+(\S+)\s*$", record)
        if not platform or platform.group(1).upper() not in ("IOS", "2") or not sdk or not minos:
            raise ValueError("Missing or non-iOS device Mach-O build-version metadata.")
        if version(minos.group(1)) != (*DEPLOYMENT_TARGET, 0):
            raise ValueError("The executable deployment target changed unexpectedly.")
        sdks.append(require_sdk(sdk.group(1)))
    # Never accept a legacy SDK command in a different architecture slice.
    if re.search(r"(?m)^\s*cmd\s+LC_VERSION_MIN_\w+\s*$", output):
        raise ValueError("Unexpected legacy Mach-O version command in release executable.")
    return sdks


def command(*args):
    return subprocess.check_output(args, text=True)


def inspect_ipa(path):
    with zipfile.ZipFile(path) as ipa:
        info = plistlib.loads(ipa.read(f"{APP_PATH}/Info.plist"))
        sdk, executable = check_plist(info)
        with tempfile.TemporaryDirectory() as temp:
            # Extract only the expected executable, not arbitrary archive paths.
            binary = pathlib.Path(temp) / "Trainkit"
            binary.write_bytes(ipa.read(f"{APP_PATH}/{executable}"))
            sdks = check_executable(command("xcrun", "vtool", "-show-build", str(binary)))
            signed = plistlib.loads(command("codesign", "-d", "--entitlements", "-", "--xml", str(binary)).encode())
            profile_path = pathlib.Path(temp) / "embedded.mobileprovision"
            profile_path.write_bytes(ipa.read(f"{APP_PATH}/embedded.mobileprovision"))
            profile = plistlib.loads(command("security", "cms", "-D", "-i", str(profile_path)).encode())
            check_push_configuration(info, signed, profile)
        if any(version(value) != version(sdk) for value in sdks):
            raise ValueError("IPA Info.plist SDK does not match the executable's SDK.")
    return sdk, sdks


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="mode", required=True)
    sub.add_parser("toolchain")
    ipa = sub.add_parser("ipa")
    ipa.add_argument("path")
    args = parser.parse_args()
    try:
        if args.mode == "toolchain":
            xcode, sdk = check_toolchain(
                command("xcodebuild", "-version"),
                command("xcrun", "--sdk", "iphoneos", "--show-sdk-version"),
            )
            print(f"Verified release toolchain: Xcode {xcode}, iOS SDK {sdk}.")
        else:
            sdk, sdks = inspect_ipa(args.path)
            print(f"Verified exported IPA: iOS SDK {sdk}; Mach-O SDKs {', '.join(sdks)}; minimum iOS 17.0; signed production APNs enabled.")
    except (ValueError, OSError, KeyError, zipfile.BadZipFile, plistlib.InvalidFileException, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Release SDK verification failed: {error}\n")


if __name__ == "__main__":
    main()
