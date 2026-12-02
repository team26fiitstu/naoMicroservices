import io
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import call, patch

from scripts.choreography_keyboard import (
    ApiError,
    ApiClient,
    describe_snapshot,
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

    def test_non_interactive_input_does_not_start_a_run(self):
        with patch("scripts.choreography_keyboard.sys.stdin.isatty", return_value=False), \
                patch("scripts.choreography_keyboard.ApiClient.request") as request:
            with self.assertRaises(ApiError):
                run("aaaaaaaa", "http://localhost:7000", "http://localhost:7001")
        request.assert_not_called()

    def test_api_failure_attempts_to_stop_active_run(self):
        request = patch.object(
            ApiClient,
            "request",
            side_effect=[
                {"states": [{"id": "s1", "label": "Ready"}]},
                {"run_id": "run-1"},
                ApiError("translator restarted"),
                {"status": "stopped"},
            ],
        )
        output = io.StringIO()
        with patch("scripts.choreography_keyboard.sys.stdin.isatty", return_value=True), \
                request as api_request, redirect_stderr(output):
            with self.assertRaisesRegex(ApiError, "translator restarted"):
                run("aaaaaaaa", "http://localhost:7000", "http://localhost:7001")

        self.assertEqual(api_request.call_args_list, [
            call("GET", "/choreography/aaaaaaaa"),
            call("POST", "/choreography/aaaaaaaa/run"),
            call("GET", "/run/run-1"),
            call("POST", "/run/run-1/stop"),
        ])
        self.assertIn("sent a stop signal for run run-1", output.getvalue())

    def test_failed_stop_reports_run_may_still_be_active(self):
        request = patch.object(
            ApiClient,
            "request",
            side_effect=[
                {"states": [{"id": "s1", "label": "Ready"}]},
                {"run_id": "run-1"},
                ApiError("translator restarted"),
                ApiError("translator unavailable"),
            ],
        )
        output = io.StringIO()
        with patch("scripts.choreography_keyboard.sys.stdin.isatty", return_value=True), \
                request, redirect_stderr(output):
            with self.assertRaisesRegex(ApiError, "translator restarted"):
                run("aaaaaaaa", "http://localhost:7000", "http://localhost:7001")

        self.assertIn("run may still be active", output.getvalue())

    def test_stopped_run_does_not_print_wait_message(self):
        request = patch.object(
            ApiClient,
            "request",
            side_effect=[
                {"states": [{"id": "s1", "label": "Ready"}]},
                {"run_id": "run-1", "status": "performing", "state_id": "s1"},
                {"run_id": "run-1", "status": "stopped", "state_id": "s1"},
            ],
        )
        output = io.StringIO()
        with patch("scripts.choreography_keyboard.sys.stdin.isatty", return_value=True), \
                request, redirect_stdout(output):
            self.assertEqual(
                run("aaaaaaaa", "http://localhost:7000", "http://localhost:7001"),
                0,
            )

        self.assertIn("Run stopped.", output.getvalue())
        self.assertNotIn("Wait for the current state to finish.", output.getvalue())


if __name__ == "__main__":
    unittest.main()
