"""Launch the real bundled app on a disposable iOS 27 simulator before release.

No test auth, fixture account, storage reset, or Health permission bypass.
The app's existing native OSLog marker means the local web interface rendered.
"""
import argparse
import json
import os
import pathlib
import re
import subprocess
import time

BUNDLE_ID = "app.trainkit.companion"
DEVICE_TYPE = "com.apple.CoreSimulator.SimDeviceType.iPhone-17"
# Prefer the device that passed both launch checks on run 47981715260.
PREFERRED_DEVICES = ("iPhone 17", "iPhone 17 Pro", "iPhone 18 Pro", "iPhone 18")
SETUP_ATTEMPTS = 2
TEMPORARY_FAILURE = 75
RUNTIME = "com.apple.CoreSimulator.SimRuntime.iOS-27-2"
PREDICATE = 'subsystem == "app.trainkit.companion" AND category == "Launch"'


class SimulatorPreparationError(RuntimeError):
    """The disposable runner could not prepare an installed test app."""


def sim(*args, timeout=90):
    return subprocess.check_output(
        ["xcrun", "simctl", *args], text=True, stderr=subprocess.STDOUT, timeout=timeout
    ).strip()


def note(message):
    print(message, flush=True)


def select_device(excluded=()):
    """Prefer an existing runner device instead of creating a new data image."""
    runtimes = json.loads(sim("list", "runtimes", "-j", timeout=180))["runtimes"]
    if not any(r.get("identifier") == RUNTIME and r.get("isAvailable") is True for r in runtimes):
        raise RuntimeError("The expected iOS 27.2 simulator runtime is unavailable.")
    devices = json.loads(sim("list", "devices", "available", "-j", timeout=180))["devices"]
    candidates = [
        d for d in devices.get(RUNTIME, [])
        if d.get("isAvailable") is True and d.get("udid") not in excluded
        and d.get("name", "").startswith("iPhone")
        and d.get("state") in ("Booted", "Shutdown")
    ]
    def rank(d):
        name = d.get("name")
        return (d.get("state") != "Booted",
                PREFERRED_DEVICES.index(name) if name in PREFERRED_DEVICES else len(PREFERRED_DEVICES),
                name, d["udid"])
    if candidates:
        chosen = min(candidates, key=rank)
        note(f"Using runner simulator {chosen['name']} ({chosen['udid']}).")
        return chosen["udid"], False
    device = sim("create", "Trainkit Release Smoke", DEVICE_TYPE, RUNTIME, timeout=180)
    note(f"Created disposable simulator {device}.")
    return device, True


def wait_for_install_service(device):
    # Boot completion alone does not prove the app installer is responding.
    # listapps exercises the simulator's app registry without installing or
    # launching Trainkit. Every attempt is time bounded.
    deadline = time.monotonic() + 210
    last_error = None
    while time.monotonic() < deadline:
        try:
            sim("listapps", device, timeout=30)
            note("Simulator app registry is responsive.")
            return
        except (OSError, subprocess.SubprocessError) as error:
            last_error = error
            time.sleep(5)
    raise RuntimeError(f"Simulator app registry did not become responsive: {last_error}")


def boot_and_install(device, app):
    note("Waiting for simulator boot and data migration.")
    # -b boots a shutdown device and waits; avoid a second competing boot call.
    sim("bootstatus", device, "-b", timeout=300)
    wait_for_install_service(device)
    note("Installing the Release simulator build (five-minute timeout).")
    sim("install", device, str(app), timeout=300)
    # Do not accept a timed-out install or a stale launch of a different app.
    installed = pathlib.Path(sim("get_app_container", device, BUNDLE_ID, "app", timeout=120))
    if not (installed / "Trainkit").is_file():
        raise RuntimeError("Installation did not produce the expected Trainkit executable.")
    note("Simulator installation verified.")


def cleanup(device, created):
    if not device:
        return
    for action in (("shutdown", "delete") if created else ("shutdown",)):
        try:
            sim(action, device, timeout=45)
        except (OSError, subprocess.SubprocessError):
            note(f"Simulator {action} did not complete during runner cleanup.")


def restart_ci_simulator_service():
    """Recover the shared daemon only on an explicitly opted-in CI runner."""
    if os.environ.get("GITHUB_ACTIONS") != "true":
        raise RuntimeError("CoreSimulator recovery is restricted to disposable GitHub runners.")
    note("Restarting the CI CoreSimulator service before the final setup attempt.")
    result = subprocess.run(
        ["killall", "-9", "com.apple.CoreSimulator.CoreSimulatorService"],
        capture_output=True, text=True, timeout=30,
    )
    # killall returns 1 when no matching service remains. The next simctl
    # command starts it through launchd; neither case proves an app launch.
    if result.returncode not in (0, 1):
        raise RuntimeError(f"CoreSimulator service restart failed ({result.returncode}).")


def prepare_device(app, recover_service=False):
    """Retry setup only, never a crash or failed render after launch."""
    excluded = set()
    for attempt in range(1, SETUP_ATTEMPTS + 1):
        device, created = None, False
        try:
            note(f"Simulator preparation attempt {attempt}/{SETUP_ATTEMPTS}.")
            device, created = select_device(excluded)
            excluded.add(device)
            boot_and_install(device, app)
            return device, created
        except (OSError, KeyError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
            note(f"Simulator preparation attempt {attempt} failed: {error}")
            cleanup(device, created)
            if attempt == SETUP_ATTEMPTS:
                raise SimulatorPreparationError("Simulator preparation exhausted its retries; no launch test or upload permitted on this runner.") from error
            if recover_service:
                # Devices share CoreSimulatorService. Selecting another device
                # alone cannot recover a hung registry/shutdown request.
                try:
                    restart_ci_simulator_service()
                except (OSError, RuntimeError, subprocess.SubprocessError) as recovery_error:
                    note(f"Simulator service recovery did not complete: {recovery_error}")
            time.sleep(5)
    raise AssertionError("Unreachable simulator preparation state.")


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
    deadline = time.monotonic() + 120
    marker = re.compile(r"\bTrainkit\[" + str(pid) + r"(?::|\])")
    started = False
    rendered = False
    note(f"{name}: checking PID {pid} and launch log markers.")
    while time.monotonic() < deadline:
        if not alive(pid):
            raise RuntimeError(f"{name}: Trainkit exited during launch (PID {pid}).")
        try:
            logs = launch_logs(device)
        except (OSError, subprocess.SubprocessError):
            # A temporarily slow log service is not evidence of a successful
            # launch. Keep checking the process and require both real markers.
            time.sleep(2)
            continue
        lines = [line for line in logs.splitlines() if marker.search(line)]
        started = started or any("Training window scene connected" in line for line in lines)
        rendered = rendered or any("Training interface rendered" in line for line in lines)
        if started and rendered:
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
    parser.add_argument("--recover-ci-service", action="store_true",
                        help="Restart CoreSimulator once between failed setup attempts on a disposable GitHub runner.")
    args = parser.parse_args()
    if args.recover_ci_service and os.environ.get("GITHUB_ACTIONS") != "true":
        parser.error("--recover-ci-service is restricted to disposable GitHub runners.")
    if not (args.app / "Trainkit").is_file():
        parser.exit(1, "Missing built simulator application.\n")
    device, created = None, False
    try:
        device, created = prepare_device(args.app, recover_service=args.recover_ci_service)
        # Once preparation succeeded, any launch/exit/render failure is fatal.
        launch_and_check(device, "Cold launch")
        sim("terminate", device, BUNDLE_ID)
        launch_and_check(device, "Relaunch")
        note("iOS 27.2 simulator release launch checks passed.")
    except SimulatorPreparationError as error:
        # A distinct exit code permits one new hosted runner, not publication.
        # This exception is raised only by prepare_device, before any launch.
        parser.exit(TEMPORARY_FAILURE, f"Simulator infrastructure unavailable: {error}\n")
    except (OSError, KeyError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
        parser.exit(1, f"Simulator release verification failed: {error}\n")
    finally:
        cleanup(device, created)


if __name__ == "__main__":
    main()
