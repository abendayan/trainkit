"""Launch the real bundled app on a disposable iOS 27 simulator before release.

No test auth, fixture account, storage reset, or Health permission bypass.
The app's existing native OSLog marker means the local web interface rendered.
"""
import argparse
import json
import pathlib
import re
import subprocess
import time

BUNDLE_ID = "app.trainkit.companion"
DEVICE_TYPE = "com.apple.CoreSimulator.SimDeviceType.iPhone-17"
RUNTIME = "com.apple.CoreSimulator.SimRuntime.iOS-27-2"
PREDICATE = 'subsystem == "app.trainkit.companion" AND category == "Launch"'


def sim(*args, timeout=90):
    return subprocess.check_output(
        ["xcrun", "simctl", *args], text=True, stderr=subprocess.STDOUT, timeout=timeout
    ).strip()


def alive(pid):
    # Simulator processes are real host processes. Check the actual PID from
    # simctl launch rather than accepting an install/launch command's exit code.
    p = subprocess.run(["ps", "-p", str(pid), "-o", "stat=", "-o", "comm="],
                       capture_output=True, text=True, timeout=10)
    return p.returncode == 0 and "Trainkit.app/Trainkit" in p.stdout and not p.stdout.lstrip().startswith("Z")


def launch_logs(device):
    # Filter at source, and print only our launch-status marker on success.
    # No network/account data is needed to verify that the UI starts.
    return sim("spawn", device, "log", "show", "--last", "3m",
               "--style", "compact", "--predicate", PREDICATE, timeout=30)


def launch_and_check(device, name):
    result = sim("launch", "--terminate-running-process", device, BUNDLE_ID)
    match = re.search(re.escape(BUNDLE_ID) + r":\s*(\d+)\s*$", result)
    if not match:
        raise RuntimeError("Could not obtain Trainkit's simulator process ID.")
    pid = int(match.group(1))
    deadline = time.monotonic() + 75
    marker = re.compile(r"Trainkit\[" + str(pid) + r":")
    started = False
    while time.monotonic() < deadline:
        if not alive(pid):
            raise RuntimeError(f"{name}: Trainkit exited during launch (PID {pid}).")
        logs = launch_logs(device)
        lines = [line for line in logs.splitlines() if marker.search(line)]
        if any("Training window scene connected" in line for line in lines):
            started = True
        if started and any("Training interface rendered" in line for line in lines):
            # Catch delayed crashes immediately after the first render.
            time.sleep(3)
            if not alive(pid):
                raise RuntimeError(f"{name}: Trainkit exited after rendering.")
            print(f"{name}: verified scene connection, rendered training interface, and live process.", flush=True)
            return
        time.sleep(2)
    raise RuntimeError(f"{name}: scene/web interface did not render before timeout.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("app", type=pathlib.Path)
    args = parser.parse_args()
    if not (args.app / "Trainkit").is_file():
        parser.exit(1, "Missing built simulator application.\n")
    device = None
    try:
        available = json.loads(sim("list", "runtimes", "-j"))["runtimes"]
        if not any(r.get("identifier") == RUNTIME and r.get("isAvailable") is True for r in available):
            raise RuntimeError("The expected iOS 27.2 simulator runtime is unavailable; do not upload without a launch test.")
        device = sim("create", "Trainkit Release Smoke", DEVICE_TYPE, RUNTIME)
        sim("boot", device, timeout=120)
        sim("bootstatus", device, "-b", timeout=180)
        sim("install", device, str(args.app), timeout=120)
        launch_and_check(device, "Cold launch")
        sim("terminate", device, BUNDLE_ID)
        launch_and_check(device, "Relaunch")
        print("iOS 27.2 simulator release launch checks passed.", flush=True)
    except (OSError, KeyError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
        parser.exit(1, f"Simulator release verification failed: {error}\n")
    finally:
        if device:
            for action in ("shutdown", "delete"):
                try:
                    sim(action, device, timeout=60)
                except (OSError, subprocess.SubprocessError):
                    pass


if __name__ == "__main__":
    main()
