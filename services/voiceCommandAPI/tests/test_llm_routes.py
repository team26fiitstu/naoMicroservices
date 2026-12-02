"""Offline contracts for backend-owned prompts and task-specific LLM responses."""

import json
import os
import sys
from unittest.mock import patch

import requests

from tests._support import OfflineCase, ROOT, load_module, response

VOICE_DIR = ROOT / "services/voiceCommandAPI"
sys.path.insert(0, str(VOICE_DIR))
voice = load_module("offline_llm_server", VOICE_DIR / "server.py")
voice.app.config.update(TESTING=True)

FRAMES = [
    {"angles": {"LShoulderPitch": -0.5, "HeadYaw": 0.1}},
    {"angles": {"LShoulderPitch": 1.5, "HeadYaw": 0.4}},
]
TASKS = (
    ("/llm/voice-commands", {"transcript": "zamávaj a sadni"}, {"commands": ["wave", "sit", "wave"]}),
    ("/llm/edit-command", {"transcript": "drep pred snímku dva", "frame_count": 5},
     {"pose": "crouch", "frame": 2, "side": "before"}),
    ("/llm/exercise-description", {"frames": FRAMES}, {"description": "Zdvihnite ruky."}),
    ("/llm/calorie-estimate", {"frames": FRAMES}, {"calories": 1.2}),
)


def completion(payload):
    return response({"choices": [{"message": {"content": json.dumps(payload)}}]})


class LlmRoutes(OfflineCase):
    def setUp(self):
        super().setUp()
        env = patch.dict(os.environ, {
            "LLM_API_KEY": "server-only-test-key",
            "LLM_API_BASE": "https://llm.example.test/",
            "LLM_MODEL": "test-model",
        })
        env.start()
        self.addCleanup(env.stop)
        self.client = voice.app.test_client()

    def test_status_exposes_only_configuration_and_cannot_be_cached(self):
        with patch.object(voice.requests, "post") as upstream:
            result = self.client.get("/llm/status")
            self.assertEqual(result.json, {"configured": True})
            self.assertEqual(result.headers["Cache-Control"], "no-store")
            with patch.dict(os.environ, {"LLM_API_KEY": "  "}):
                self.assertEqual(self.client.get("/llm/status").json, {"configured": False})
            self.assertEqual(self.client.get("/llm/status").json, {"configured": True})
        upstream.assert_not_called()

    def test_tasks_build_prompts_and_use_server_credentials(self):
        for path, body, output in TASKS:
            with self.subTest(path=path):
                with patch.object(voice.requests, "post", return_value=completion(output)) as upstream:
                    result = self.client.post(path, json=body)
                self.assertEqual(result.status_code, 200)
                self.assertEqual(result.json, output)
                upstream.assert_called_once()
                args, kwargs = upstream.call_args
                self.assertEqual(args, ("https://llm.example.test/v1/chat/completions",))
                self.assertEqual(kwargs["headers"], {"Authorization": "Bearer server-only-test-key"})
                self.assertEqual(kwargs["timeout"], (5, 60))
                self.assertFalse(kwargs["allow_redirects"])
                payload = kwargs["json"]
                self.assertEqual(payload["model"], "test-model")
                self.assertEqual(payload["response_format"], {"type": "json_object"})
                system, user = payload["messages"]
                self.assertEqual(system["role"], "system")
                self.assertEqual(user["role"], "user")
                if "transcript" in body:
                    from pose_registry import POSES
                    for pose in POSES:
                        self.assertIn(pose, system["content"])
                    self.assertEqual(user["content"], body["transcript"])
                    if "frame_count" in body:
                        self.assertIn("frames numbered 1 to 5", system["content"])
                        self.assertIn("drep→crouch", system["content"])
                else:
                    self.assertEqual(user["content"],
                                     "Exercise has 2 keyframes. Joint range-of-motion: "
                                     "HeadYaw: 0.30 rad, LShoulderPitch: 2.00 rad.")
                    self.assertIn("fitness expert", system["content"])
                    if "description" in output:
                        self.assertIn("Slovak", system["content"])

    def test_generic_completion_route_is_removed(self):
        with patch.object(voice.requests, "post") as upstream:
            result = self.client.post("/llm/completion", json={"system": "custom", "user": "custom"})
        self.assertEqual(result.status_code, 404)
        upstream.assert_not_called()

    def test_custom_prompts_and_provider_settings_are_rejected(self):
        for path, body, _ in TASKS:
            for field in ("system", "user", "prompt", "messages", "model", "api_key", "url", "poses"):
                with self.subTest(path=path, field=field):
                    with patch.object(voice.requests, "post") as upstream:
                        result = self.client.post(path, json={**body, field: "client-controlled"})
                    self.assertEqual(result.status_code, 400)
                    upstream.assert_not_called()

    def test_missing_key_disables_all_tasks_without_contacting_provider(self):
        with patch.dict(os.environ, {"LLM_API_KEY": ""}), patch.object(voice.requests, "post") as upstream:
            for path, body, _ in TASKS:
                self.assertEqual(self.client.post(path, json=body).status_code, 503)
        upstream.assert_not_called()

    def test_invalid_json_and_request_shapes_are_rejected(self):
        with patch.object(voice.requests, "post") as upstream:
            for path, _, _ in TASKS:
                for body in (None, [], "text", {}):
                    with self.subTest(path=path, body=body):
                        result = self.client.post(path, data=json.dumps(body), content_type="application/json")
                        self.assertEqual(result.status_code, 400)
                result = self.client.post(path, data="not JSON", content_type="application/json")
                self.assertEqual(result.status_code, 400)
        upstream.assert_not_called()

    def test_invalid_transcripts_and_frame_counts_are_rejected(self):
        with patch.object(voice.requests, "post") as upstream:
            for path, body, _ in TASKS[:2]:
                for transcript in (None, 1, [], "", "  ", "x" * 4001):
                    with self.subTest(path=path, transcript_type=type(transcript)):
                        result = self.client.post(path, json={**body, "transcript": transcript})
                        self.assertEqual(result.status_code, 400)
            for count in (None, True, 0, -1, 1.5, "5", 10001):
                result = self.client.post("/llm/edit-command", json={"transcript": "wave", "frame_count": count})
                self.assertEqual(result.status_code, 400)
        upstream.assert_not_called()

    def test_invalid_frame_data_is_rejected(self):
        invalid_frames = [None, [], {}, [None], [{}], [{"angles": []}], [{"angles": {}}],
                          [{"angles": {"untrusted joint name": 1}}], FRAMES * 5001]
        invalid_frames += [[{"angles": {"HeadYaw": value}}]
                           for value in (None, True, "1", [], float("nan"), float("inf"), 10 ** 400)]
        invalid_frames.append([{"angles": {"HeadYaw": -1e308}}, {"angles": {"HeadYaw": 1e308}}])
        with patch.object(voice.requests, "post") as upstream:
            for path, _, _ in TASKS[2:]:
                for frames in invalid_frames:
                    with self.subTest(path=path, frames_type=type(frames)):
                        result = self.client.post(path, json={"frames": frames})
                        self.assertEqual(result.status_code, 400)
        upstream.assert_not_called()

    def test_provider_failures_are_not_retried_or_exposed(self):
        failures = (
            requests.ReadTimeout("server-only-test-key"),
            requests.ConnectionError("server-only-test-key"),
            response({"error": "server-only-test-key"}, 401),
            response({"error": "server-only-test-key"}, 429),
            response({"error": "server-only-test-key"}, 503),
            response({}, 302),
        )
        for failure in failures:
            with self.subTest(failure=failure):
                with patch.object(voice.requests, "post",
                                  side_effect=failure if isinstance(failure, Exception) else None,
                                  return_value=failure) as upstream:
                    result = self.client.post("/llm/voice-commands", json={"transcript": "wave"})
                self.assertEqual(result.status_code, 502)
                self.assertNotIn("server-only-test-key", result.get_data(as_text=True))
                upstream.assert_called_once()

    def test_malformed_provider_responses_return_502(self):
        payloads = [None, {}, {"choices": []}, {"choices": [None]}] + [
            {"choices": [{"message": {"content": content}}]}
            for content in (None, "not JSON", "[]", "null", "1")
        ]
        for payload in payloads:
            with self.subTest(payload=payload):
                with patch.object(voice.requests, "post", return_value=response(payload)):
                    result = self.client.post("/llm/voice-commands", json={"transcript": "wave"})
                self.assertEqual(result.status_code, 502)
        invalid_json = response(None)
        invalid_json.json.side_effect = ValueError("not JSON")
        with patch.object(voice.requests, "post", return_value=invalid_json):
            self.assertEqual(self.client.post("/llm/voice-commands", json={"transcript": "wave"}).status_code, 502)

    def test_invalid_task_results_return_502(self):
        invalid_results = (
            [{}, {"commands": "wave"}, {"commands": [{}]}, {"commands": ["wave", None]}],
            [{}, {"pose": [], "frame": 2, "side": "before"},
             {"pose": "unknown", "frame": 2, "side": "before"},
             *[{"pose": "wave", "frame": frame, "side": "before"}
               for frame in (-1, 0, 6, 1.5, True, "2")],
             {"pose": "wave", "frame": 2, "side": "invalid"}],
            [{}, {"description": 1}, {"description": "  "}, {"description": "x" * 501}],
            [{}, *[{"calories": value} for value in (True, "1.2", 0, -1, float("nan"), float("inf"))]],
        )
        for (path, body, _), results in zip(TASKS, invalid_results):
            for output in results:
                with self.subTest(path=path, output=output):
                    with patch.object(voice.requests, "post", return_value=completion(output)):
                        self.assertEqual(self.client.post(path, json=body).status_code, 502)

    def test_unknown_voice_commands_are_filtered_without_losing_valid_commands(self):
        cases = (
            (["wave", "unknown", "sit", "wave"], ["wave", "sit", "wave"]),
            (["unknown"], []),
        )
        for commands, expected in cases:
            with self.subTest(commands=commands):
                with patch.object(voice.requests, "post", return_value=completion({"commands": commands})):
                    result = self.client.post("/llm/voice-commands", json={"transcript": "wave and sit"})
                self.assertEqual(result.status_code, 200)
                self.assertEqual(result.json, {"commands": expected})

    def test_unrecognized_commands_and_partial_edits_are_valid(self):
        outputs = (
            ("/llm/voice-commands", {"transcript": "nothing"}, {"commands": []}),
            ("/llm/edit-command", {"transcript": "nothing", "frame_count": 5},
             {"pose": None, "frame": None, "side": None}),
            ("/llm/edit-command", {"transcript": "before two", "frame_count": 5},
             {"pose": None, "frame": 2, "side": "before"}),
        )
        for path, body, output in outputs:
            with patch.object(voice.requests, "post", return_value=completion(output)):
                result = self.client.post(path, json=body)
            self.assertEqual(result.status_code, 200)
            self.assertEqual(result.json, output)

    def test_provider_metadata_is_not_returned(self):
        for path, body, output in TASKS:
            with patch.object(voice.requests, "post", return_value=completion({**output, "detail": "private"})):
                result = self.client.post(path, json=body)
            self.assertEqual(result.json, output)
