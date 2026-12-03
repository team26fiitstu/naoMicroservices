import io
import os
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import MagicMock, call, patch

from scripts.choreography_keyboard import (
    ApiError,
    ApiClient,
    describe_snapshot,
    read_key,
    run,
    transition_for_key,
)


class TransitionKeyMapping(unittest.TestCase):
    def setUp(self):
        self.snapshot = {
            "outgoing_transitions": [
                {"id": "first", "label": "First"},
                {"id": "second", "label": "Second"},
                {"id": "tenth", "label": "Tenth"},
            ]
        }

    def test_numeric_keys_select_api_ordered_transitions(self):
        self.assertEqual(transition_for_key(self.snapshot, "1")["id"], "first")
        self.assertEqual(transition_for_key(self.snapshot, "3")["id"], "tenth")

    def test_key_without_transition_or_non_numeric_key_is_ignored(self):
        self.assertIsNone(transition_for_key(self.snapshot, "4"))
        self.assertIsNone(transition_for_key(self.snapshot, "q"))

    def test_snapshot_displays_target_state_label(self):
        snapshot = {
            "state_id": "s1",
            "status": "waiting",
            "outgoing_transitions": [{"id": "next", "label": "Continue", "to": "s2"}],
        }
        output = io.StringIO()
        with redirect_stdout(output):
            describe_snapshot(snapshot, {"s1": "Ready", "s2": "Finish"})
        self.assertIn("Finish [s2]", output.getvalue())

    @unittest.skipIf(os.name == "nt", "POSIX terminal input only")
    def test_read_key_reads_one_byte_from_file_descriptor(self):
        stdin = MagicMock()
        stdin.isatty.return_value = True
        stdin.fileno.return_value = 17
        with patch("scripts.choreography_keyboard.sys.stdin", stdin), \
                patch("scripts.choreography_keyboard.termios.tcgetattr", return_value=[]), \
                patch("scripts.choreography_keyboard.termios.tcsetattr"), \
                patch("scripts.choreography_keyboard.tty.setraw"), \
                patch("scripts.choreography_keyboard.select.select", return_value=([17], [], [])), \
                patch("scripts.choreography_keyboard.os.read", return_value=b"2") as read:
            self.assertEqual(read_key(0.1), "2")
        read.assert_called_once_with(17, 1)

    def test_non_interactive_input_does_not_start_a_run(self):
        with patch("scripts.choreography_keyboard.sys.stdin.isatty", return_value=False), \
                patch("scripts.choreography_keyboard.ApiClient.request") as request:
            with self.assertRaises(ApiError):
                run("aaaaaaaa", "http://localhost:7000", "http://localhost:7001")
        request.assert_not_called()

    def test_poll_api_error_does_not_stop_run_and_q_still_can(self):
        request = patch.object(
            ApiClient,
            "request",
            side_effect=[
                {"states": [{"id": "s1", "label": "Ready"}]},
                {"run_id": "run-1", "status": "performing", "state_id": "s1"},
                ApiError("translator timed out"),
                {"run_id": "run-1", "status": "stopped"},
            ],
        )
        stderr = io.StringIO()
        with patch("scripts.choreography_keyboard.sys.stdin.isatty", return_value=True), \
                patch("scripts.choreography_keyboard.read_key", return_value="q"), \
                request as api_request, redirect_stderr(stderr):
            self.assertEqual(
                run("aaaaaaaa", "http://localhost:7000", "http://localhost:7001"),
                0,
            )

        self.assertEqual(api_request.call_args_list, [
            call("GET", "/choreography/aaaaaaaa"),
            call("POST", "/choreography/aaaaaaaa/run"),
            call("GET", "/run/run-1"),
            call("POST", "/run/run-1/stop"),
        ])
        self.assertIn("API error: translator timed out", stderr.getvalue())

    def test_signal_409_is_reported_without_stopping_the_run(self):
        request = patch.object(
            ApiClient,
            "request",
            side_effect=[
                {"states": [{"id": "s1", "label": "Ready"}]},
                {"run_id": "run-1", "status": "waiting", "state_id": "s1"},
                {
                    "run_id": "run-1",
                    "status": "waiting",
                    "state_id": "s1",
                    "outgoing_transitions": [{"id": "next", "label": "Continue", "to": "s2"}],
                },
                {
                    "run_id": "run-1",
                    "status": "waiting",
                    "state_id": "s1",
                    "outgoing_transitions": [{"id": "next", "label": "Continue", "to": "s2"}],
                },
                ApiError("API returned HTTP 409: run must be waiting for a signal"),
                {"run_id": "run-1", "status": "stopped"},
            ],
        )
        stdout = io.StringIO()
        stderr = io.StringIO()
        with patch("scripts.choreography_keyboard.sys.stdin.isatty", return_value=True), \
                patch("scripts.choreography_keyboard.read_key", side_effect=["1", "q"]), \
                request as api_request, redirect_stdout(stdout), redirect_stderr(stderr):
            self.assertEqual(
                run("aaaaaaaa", "http://localhost:7000", "http://localhost:7001"),
                0,
            )

        self.assertIn("API error: API returned HTTP 409", stderr.getvalue())
        self.assertNotIn("/run/run-1/stop", [
            item.args[1] for item in api_request.call_args_list[:-1]
        ])

    def test_refresh_of_stopped_run_exits_cleanly(self):
        request = patch.object(
            ApiClient,
            "request",
            side_effect=[
                {"states": [{"id": "s1", "label": "Ready"}]},
                {"run_id": "run-1", "status": "performing", "state_id": "s1"},
                {"run_id": "run-1", "status": "stopped", "state_id": "s1"},
            ],
        )
        stdout = io.StringIO()
        with patch("scripts.choreography_keyboard.sys.stdin.isatty", return_value=True), \
                patch("scripts.choreography_keyboard.read_key") as read, \
                request, redirect_stdout(stdout):
            self.assertEqual(
                run("aaaaaaaa", "http://localhost:7000", "http://localhost:7001"),
                0,
            )

        read.assert_not_called()
        self.assertIn("Run stopped.", stdout.getvalue())
        self.assertNotIn("Wait for the current state to finish.", stdout.getvalue())

    def test_q_after_ui_stop_409_checks_run_and_exits_successfully(self):
        request = patch.object(
            ApiClient,
            "request",
            side_effect=[
                {"states": [{"id": "s1", "label": "Ready"}]},
                {"run_id": "run-1", "status": "performing", "state_id": "s1"},
                {"run_id": "run-1", "status": "waiting", "state_id": "s1"},
                ApiError("API returned HTTP 409: run already stopped"),
                {"run_id": "run-1", "status": "stopped", "state_id": "s1"},
            ],
        )
        stdout = io.StringIO()
        stderr = io.StringIO()
        with patch("scripts.choreography_keyboard.sys.stdin.isatty", return_value=True), \
                patch("scripts.choreography_keyboard.read_key", return_value="q"), \
                request as api_request, redirect_stdout(stdout), redirect_stderr(stderr):
            self.assertEqual(
                run("aaaaaaaa", "http://localhost:7000", "http://localhost:7001"),
                0,
            )

        self.assertEqual(api_request.call_args_list[-2].args, ("POST", "/run/run-1/stop"))
        self.assertEqual(api_request.call_args_list[-1].args, ("GET", "/run/run-1"))
        self.assertIn("Run stopped.", stdout.getvalue())
        self.assertIn("API error: API returned HTTP 409", stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
