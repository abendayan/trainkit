"""Release simulator gate regressions; no real simulator required for these mocks."""
import json
import pathlib
import subprocess
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import check_simulator_launch as launch


def device(name, udid, state="Shutdown"):
    return {"name": name, "udid": udid, "state": state, "isAvailable": True}


class SimulatorGateTests(unittest.TestCase):
    def test_existing_device_selected_and_failed_device_excluded(self):
        runtimes = json.dumps({"runtimes": [{"identifier": launch.RUNTIME, "isAvailable": True}]})
        devices = json.dumps({"devices": {launch.RUNTIME: [
            device("iPhone 18 Pro", "first"),
            device("iPhone 17", "booted", "Booted"),
            device("iPhone 17 Pro", "next"),
        ]}})
        with patch.object(launch, "sim", side_effect=[runtimes, devices, runtimes, devices]) as sim:
            self.assertEqual(launch.select_device(), ("booted", False))
            self.assertEqual(launch.select_device({"booted"}), ("next", False))
            self.assertTrue(all(call.args[0] == "list" for call in sim.call_args_list))

    def test_setup_timeout_retries_other_device_only(self):
        timeout = subprocess.TimeoutExpired("simctl install", 300)
        with patch.object(launch, "select_device", side_effect=[("first", False), ("second", True)]) as select, \
             patch.object(launch, "boot_and_install", side_effect=[timeout, None]), \
             patch.object(launch, "cleanup") as cleanup, patch.object(launch.time, "sleep"):
            self.assertEqual(launch.prepare_device(pathlib.Path("/app")), ("second", True))
            self.assertEqual(select.call_count, 2)
            cleanup.assert_called_once_with("first", False)

    def test_exhausted_setup_does_not_pass(self):
        with patch.object(launch, "select_device", side_effect=[("first", False), ("second", False)]), \
             patch.object(launch, "boot_and_install", side_effect=RuntimeError("installer unavailable")), \
             patch.object(launch, "cleanup"), patch.object(launch.time, "sleep"):
            with self.assertRaisesRegex(launch.SimulatorPreparationError, "exhausted its retries"):
                launch.prepare_device(pathlib.Path("/app"))

    def test_cli_only_returns_retry_code_for_preparation_exhaustion(self):
        argv = ["check_simulator_launch.py", "/app"]
        with patch.object(sys, "argv", argv), patch.object(pathlib.Path, "is_file", return_value=True), \
             patch.object(launch, "prepare_device", side_effect=launch.SimulatorPreparationError("installer unavailable")), \
             patch.object(launch, "launch_and_check") as launch_check, patch.object(launch, "cleanup"):
            with self.assertRaises(SystemExit) as failure:
                launch.main()
            self.assertEqual(failure.exception.code, launch.TEMPORARY_FAILURE)
            launch_check.assert_not_called()

    def test_cli_runtime_failure_never_requests_another_runner(self):
        argv = ["check_simulator_launch.py", "/app"]
        with patch.object(sys, "argv", argv), patch.object(pathlib.Path, "is_file", return_value=True), \
             patch.object(launch, "prepare_device", return_value=("device", False)), \
             patch.object(launch, "launch_and_check", side_effect=RuntimeError("app crashed")) as launch_check, \
             patch.object(launch, "cleanup") as cleanup:
            with self.assertRaises(SystemExit) as failure:
                launch.main()
            self.assertEqual(failure.exception.code, 1)
            launch_check.assert_called_once_with("device", "Cold launch")
            cleanup.assert_called_once_with("device", False)

    def test_real_process_exit_is_fatal(self):
        with patch.object(launch, "sim", return_value=launch.BUNDLE_ID + ": 123"), \
             patch.object(launch, "alive", return_value=False):
            with self.assertRaisesRegex(RuntimeError, "exited during launch"):
                launch.launch_and_check("device", "Cold launch")

    def test_requires_scene_and_render_and_live_process(self):
        logs = "Trainkit[123:1] Training window scene connected\nTrainkit[123:1] Training interface rendered"
        with patch.object(launch, "sim", return_value=launch.BUNDLE_ID + ": 123"), \
             patch.object(launch, "alive", side_effect=[True, False]), \
             patch.object(launch, "launch_logs", return_value=logs), patch.object(launch.time, "sleep"):
            with self.assertRaisesRegex(RuntimeError, "exited after rendering"):
                launch.launch_and_check("device", "Cold launch")
        with patch.object(launch, "sim", return_value=launch.BUNDLE_ID + ": 123"), \
             patch.object(launch, "alive", return_value=True), \
             patch.object(launch, "launch_logs", return_value=logs), patch.object(launch.time, "sleep"):
            launch.launch_and_check("device", "Cold launch")


if __name__ == "__main__":
    unittest.main()
