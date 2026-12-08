"""Offline HTTP tests for translator routes."""
import io
import os
import sys
import tempfile
import time
from unittest.mock import patch

import requests
from werkzeug.datastructures import FileStorage

from tests._support import OfflineCase, ROOT, load_module, response

TRANSLATOR_DIR = ROOT / "services/translator"
sys.path.insert(0, str(TRANSLATOR_DIR))
with patch("os.makedirs"):
    translator = load_module("offline_translator_server", TRANSLATOR_DIR / "nao_pose_service.py")
translator.app.config.update(TESTING=True, PROPAGATE_EXCEPTIONS=False)

LANDMARKS = {
    name: {"x": x, "y": y, "z": -0.2}
    for name, x, y in (
        ("Left shoulder", .6, .4), ("Right shoulder", .4, .4),
        ("Left elbow", .7, .5), ("Right elbow", .3, .5),
        ("Left wrist", .8, .6), ("Right wrist", .2, .6),
    )
}
ANGLES = {"angles": [0.1] * 22}
ANGLES.update({key: 0.1 for key in (
    "LShoulderPitch", "LShoulderRoll", "LElbowRoll", "LElbowYaw",
    "RShoulderPitch", "RShoulderRoll", "RElbowRoll", "RElbowYaw",
)})
SUMMARY = {
    "total_frames": 1, "valid_frames": 1, "invalid_frames": 0,
    "valid_landmarks": [LANDMARKS], "valid_image_paths": [],
    "invalid_image_paths": [], "landmarks_valid_json": "stub.json",
    "landmarks_all_json": "stub-all.json",
}


class TranslatorRoutes(OfflineCase):
    def setUp(self):
        super().setUp()
        # Cleanup assertions must not depend on frames from local robot sessions.
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        frames_root = patch.object(translator, "VIDEO_FRAMES_ROOT", temporary.name)
        frames_root.start()
        self.addCleanup(frames_root.stop)
        self.client = translator.app.test_client()
        runs = translator.choreography_runs
        with runs._run_registry_lock:
            runs._runs.clear()
            runs._stopped_run_ids.clear()
            runs._current_run_id = None
            runs._starting = False
            runs._reservation_uncertain_until = 0

    def upload(self, route, field, data=b"fake-media", **fields):
        fields[field] = (io.BytesIO(data), "sample." + ("jpg" if field == "image" else "mp4"))
        return self.client.post(route, data=fields)

    def wait_run_status(self, run_id, status):
        deadline = time.monotonic() + 3
        while time.monotonic() < deadline:
            current = self.client.get(f"/run/{run_id}").json
            if current["status"] == status:
                return current
            time.sleep(0.005)
        self.fail(f"run did not reach {status}: {current}")

    def test_health_and_landmarks(self):
        self.assertEqual(self.client.get("/test").status_code, 200)
        with patch.object(translator, "translate_arms", return_value=ANGLES) as convert:
            result = self.client.post("/arms/from_landmarks", json=LANDMARKS)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json["nao_angles"], ANGLES["angles"])
        convert.assert_called_once_with(LANDMARKS)
        self.assertEqual(self.client.post("/arms/from_landmarks", data="bad").status_code, 400)
        self.assertEqual(self.client.post("/arms/from_landmarks", json={"Nose": {}}).status_code, 400)
        with patch.object(translator, "translate_arms", side_effect=ValueError("bad pose")):
            self.assertEqual(self.client.post("/arms/from_landmarks", json=LANDMARKS).status_code, 500)

    def test_image_exercise(self):
        with patch.object(translator.requests, "post", side_effect=[response(LANDMARKS), response({"id": "ex1"}, 201)]) as post, patch.object(translator, "translate_arms", return_value=ANGLES):
            result = self.upload("/exercise/from_image", "image", name="demo")
        self.assertEqual((result.status_code, result.json["id"]), (201, "ex1"))
        self.assertEqual(post.call_count, 2)
        self.assertEqual(post.call_args_list[1].kwargs["files"]["source"], (None, "image"))
        self.assertEqual(self.client.post("/exercise/from_image").status_code, 400)
        with patch.object(translator.requests, "post", return_value=response({}, 200)):
            self.assertEqual(self.upload("/exercise/from_image", "image").status_code, 422)
        with patch.object(translator.requests, "post", side_effect=requests.Timeout("pose timeout")):
            self.assertEqual(self.upload("/exercise/from_image", "image").status_code, 502)

    def test_image_robot_route(self):
        with patch.object(translator, "call_pose_service", return_value=LANDMARKS), patch.object(translator, "translate_arms", return_value=ANGLES), patch.object(translator, "call_nao_set_pose", return_value={"success": True}) as nao, patch.object(FileStorage, "save"):
            result = self.upload("/arms/from_image", "image")
        self.assertEqual(result.status_code, 200)
        nao.assert_called_once_with(ANGLES["angles"])
        self.assertEqual(self.client.post("/arms/from_image").status_code, 400)
        with patch("werkzeug.datastructures.FileStorage.save"), patch.object(translator, "call_pose_service", side_effect=requests.Timeout("pose")):
            self.assertEqual(self.upload("/arms/from_image", "image").status_code, 502)

    def test_video_routes(self):
        for route, status in (("/exercise/from_video", 201), ("/arms/from_video", 200)):
            with self.subTest(route=route):
                with patch.object(translator, "process_video_bytes", return_value=dict(SUMMARY)), patch.object(translator, "translate_arms", return_value=ANGLES), patch.object(translator, "call_exercise_create", return_value={"id": "ex1"}), patch.object(translator, "call_nao_set_pose", return_value={"success": True}), patch.object(translator.os, "makedirs"):
                    result = self.upload(route, "video", fps="2")
                self.assertEqual(result.status_code, status)
                self.assertEqual(self.client.post(route).status_code, 400)
                self.assertEqual(self.upload(route, "video", fps="bad").status_code, 400)
                with patch.object(translator, "process_video_bytes", return_value=dict(SUMMARY, valid_frames=0)), patch.object(translator.os, "makedirs"):
                    self.assertEqual(self.upload(route, "video").status_code, 422)
                with patch.object(translator, "process_video_bytes", side_effect=requests.Timeout("pose")), patch.object(translator.os, "makedirs"):
                    self.assertEqual(self.upload(route, "video").status_code, 502)

    def test_video_max_frames_preserves_saved_payload(self):
        summary = dict(SUMMARY, valid_frames=2, valid_landmarks=[LANDMARKS, LANDMARKS], valid_image_paths=[])
        with patch.object(translator, "process_video_bytes", return_value=summary) as process, patch.object(translator, "translate_arms", return_value=ANGLES), patch.object(translator, "call_exercise_create", return_value={"id": "ex1"}) as create:
            result = self.upload("/exercise/from_video", "video", data=b"video-bytes", fps="2", seconds="5", max_frames="1", name="demo")
        self.assertEqual(result.status_code, 201)
        self.assertEqual(len(create.call_args.kwargs["frames"]), 1)
        self.assertEqual(create.call_args.kwargs["frames"][0]["nao_angles"], ANGLES["angles"])
        self.assertEqual(create.call_args.kwargs["media_bytes"], b"video-bytes")
        self.assertEqual(create.call_args.kwargs["name"], "demo")
        self.assertEqual(process.call_args.kwargs["number_frames_per_sec"], 2)
        self.assertEqual(process.call_args.kwargs["number_seconds_to_process"], 5)

    def test_video_range_reaches_pose_processing_and_is_saved(self):
        cases = (
            ({}, (0, -1), {"start": 0, "end": None}),
            ({"start": "2.5", "end": "7.25"}, (2.5, 7.25), {"start": 2.5, "end": 7.25}),
            ({"start": "3"}, (3, -1), {"start": 3, "end": None}),
        )
        for fields, expected, saved in cases:
            with self.subTest(fields=fields):
                with patch.object(translator, "process_video_bytes", return_value=dict(SUMMARY)) as process, \
                        patch.object(translator, "translate_arms", return_value=ANGLES), \
                        patch.object(translator, "call_exercise_create", return_value={"id": "ex1"}) as create:
                    result = self.upload("/exercise/from_video", "video", **fields)
                self.assertEqual(result.status_code, 201)
                kwargs = process.call_args.kwargs
                self.assertEqual((kwargs["start_seconds"], kwargs["end_seconds"]), expected)
                self.assertEqual(create.call_args.kwargs["video_range"], saved)
                self.assertEqual(create.call_args.kwargs["source"], "video")

    def test_video_range_is_sent_to_config_service(self):
        with patch.object(translator, "request_with_retries", return_value=response({"id": "ex1"})) as send:
            translator.call_exercise_create("demo", [], video_range={"start": 2.5, "end": None})
        self.assertEqual(send.call_args.kwargs["files"]["video_range"][1], '{"start": 2.5, "end": null}')
        with patch.object(translator, "request_with_retries", return_value=response({"id": "ex1"})) as send:
            translator.call_exercise_create("demo", [])
        self.assertNotIn("video_range", send.call_args.kwargs["files"])
        self.assertNotIn("source", send.call_args.kwargs["files"])
        with patch.object(translator, "request_with_retries", return_value=response({"id": "ex1"})) as send:
            translator.call_exercise_create("demo", [], source="image")
        self.assertEqual(send.call_args.kwargs["files"]["source"], (None, "image"))

    def test_invalid_video_range_is_rejected_before_processing(self):
        cases = (
            {"start": "abc"},
            {"start": "-1"},
            {"start": "5", "end": "5"},
            {"start": "5", "end": "2"},
            {"end": "nan"},
        )
        for fields in cases:
            with self.subTest(fields=fields):
                with patch.object(translator, "process_video_bytes") as process:
                    result = self.upload("/exercise/from_video", "video", **fields)
                self.assertEqual(result.status_code, 400)
                self.assertIn("error", result.json)
                process.assert_not_called()

    def test_frame_image_retry_resends_full_image(self):
        with tempfile.TemporaryDirectory() as tmp:
            image_path = os.path.join(tmp, "frame.png")
            with open(image_path, "wb") as handle:
                handle.write(b"png-bytes")
            summary = dict(SUMMARY, valid_image_paths=[image_path])
            uploads = []

            def upload_image(url, **kwargs):
                if "/image" not in url:
                    return response({"id": "ex1"}, 201)
                content = kwargs["files"]["image"][1]
                # requests reads file objects to EOF while preparing a request
                uploads.append(content.read() if hasattr(content, "read") else content)
                return response({}, 503 if len(uploads) == 1 else 200)

            with patch.dict(os.environ, {"HTTP_RETRY_BACKOFF_SECONDS": "0"}), \
                    patch.object(translator, "process_video_bytes", return_value=summary), \
                    patch.object(translator, "translate_arms", return_value=ANGLES), \
                    patch.object(translator.requests, "post", side_effect=upload_image), \
                    patch.object(translator.os, "makedirs"):
                result = self.upload("/exercise/from_video", "video", name="demo")
        self.assertEqual(result.status_code, 201)
        self.assertEqual(uploads, [b"png-bytes", b"png-bytes"])

    def test_video_upload_leaves_no_temporary_frames_behind(self):
        # process_video_bytes writes frame images into whatever output_dir it
        # receives; the route must pass a temp dir that is removed afterwards,
        # regardless of whether the upload succeeds.
        captured_dirs = []

        def fake_process_video_bytes(video_bytes, output_dir, **kwargs):
            captured_dirs.append(output_dir)
            image_path = os.path.join(output_dir, "frame_0000.png")
            with open(image_path, "wb") as handle:
                handle.write(b"png-bytes")
            summary = dict(SUMMARY, valid_image_paths=[image_path])
            return summary

        with patch.object(translator, "process_video_bytes", side_effect=fake_process_video_bytes), \
                patch.object(translator, "translate_arms", return_value=ANGLES), \
                patch.object(translator, "call_exercise_create", return_value={"id": "ex1"}), \
                patch.object(translator.requests, "post", return_value=response({}, 201)):
            result = self.upload("/exercise/from_video", "video", name="demo")

        self.assertEqual(result.status_code, 201)
        self.assertEqual(len(captured_dirs), 1)
        self.assertFalse(os.path.exists(captured_dirs[0]))
        self.assertFalse(os.path.isdir(translator.VIDEO_FRAMES_ROOT) and any(
            os.scandir(translator.VIDEO_FRAMES_ROOT)
        ))

        # a failed upload (no valid frames) must also clean up its temp dir
        captured_dirs.clear()
        with patch.object(translator, "process_video_bytes",
                           side_effect=lambda video_bytes, output_dir, **kw: (
                               captured_dirs.append(output_dir), dict(SUMMARY, valid_frames=0))[1]):
            failed = self.upload("/exercise/from_video", "video", name="demo")
        self.assertEqual(failed.status_code, 422)
        self.assertEqual(len(captured_dirs), 1)
        self.assertFalse(os.path.exists(captured_dirs[0]))

    def test_side_effect_calls_are_not_retried_on_timeouts_or_5xx(self):
        calls = (
            (translator.call_nao_set_pose, ([0.1] * 22,)),
            (translator.call_nao_voice_lines, ({"lang": "English"},)),
        )
        for function, args in calls:
            with self.subTest(function=function.__name__):
                with patch.object(translator, "request_with_retries", return_value=response({})) as send:
                    function(*args)
                self.assertIs(send.call_args.kwargs["idempotent"], False)

    def test_exercise_create_sends_idempotency_key(self):
        with patch.object(translator, "request_with_retries", return_value=response({"id": "ex1"})) as send:
            translator.call_exercise_create("demo", [])
            translator.call_exercise_create("demo", [])
        keys = [call.kwargs["headers"]["Idempotency-Key"] for call in send.call_args_list]
        self.assertTrue(all(keys))
        self.assertNotEqual(keys[0], keys[1])  # each new exercise gets its own key
        self.assertIs(send.call_args.kwargs["idempotent"], True)

    def test_exercise_create_with_lost_response_is_repeated_with_same_key(self):
        # The first attempt is processed but its response is lost. The retry carries
        # the same key, so the config service returns that exercise instead of a duplicate.
        for failure in (requests.ReadTimeout("response lost"), response({"error": "bad gateway"}, 502)):
            with self.subTest(failure=failure):
                outcomes = [failure, response({"id": "ex1"}, 200)]

                def upstream_post(url, **kwargs):
                    outcome = outcomes.pop(0)
                    if isinstance(outcome, Exception):
                        raise outcome
                    return outcome

                with patch.dict(os.environ, {"HTTP_RETRY_BACKOFF_SECONDS": "0"}), \
                        patch.object(translator.requests, "post", side_effect=upstream_post) as upstream:
                    config = translator.call_exercise_create("demo", [{"nao_angles": [0.1]}])
                self.assertEqual(config, {"id": "ex1"})
                self.assertEqual(upstream.call_count, 2)
                keys = {call.kwargs["headers"]["Idempotency-Key"] for call in upstream.call_args_list}
                self.assertEqual(len(keys), 1)

    def test_delete_with_lost_response_is_not_repeated(self):
        # The first DELETE is processed but its response is lost. A retry would hit
        # a 404 and make the UI report a failure for an exercise that is gone.
        for failure in (requests.ReadTimeout("response lost"), response({"error": "bad gateway"}, 502)):
            with self.subTest(failure=failure):
                lost = failure if isinstance(failure, Exception) else None
                with patch.dict(os.environ, {"HTTP_RETRY_BACKOFF_SECONDS": "0"}), \
                        patch.object(translator.requests, "delete", side_effect=lost,
                                     return_value=None if lost else failure) as upstream:
                    result = self.client.delete("/exercise/ex1")
                self.assertEqual(upstream.call_count, 1)
                self.assertEqual(result.status_code, 502)

    def test_voice_line_is_never_retried(self):
        with patch.object(translator, "request_with_retries", return_value=response({})) as send:
            translator.call_nao_voice_lines({"lang": "English"})
        self.assertEqual(send.call_args.kwargs["max_attempts"], 1)

    def test_robot_reservation_and_owner_header(self):
        with patch.object(translator, "request_with_retries", return_value=response({"success": True})) as send:
            self.assertIsNone(translator.reserve_robot_for_run("run-a"))
            self.assertEqual(send.call_args.args[:2], ("POST", translator.ROBOT_RESERVATION_URL))
            translator._robot_run_context.token = "run-a"
            try:
                translator.call_nao_set_pose([0.1] * 22)
                self.assertEqual(send.call_args.kwargs["headers"], {"X-Robot-Run-Token": "run-a"})
                translator.call_nao_voice_lines({"lang": "English"})
                self.assertEqual(send.call_args.kwargs["headers"], {"X-Robot-Run-Token": "run-a"})
            finally:
                del translator._robot_run_context.token
            translator.release_robot_reservation("run-a")
            self.assertEqual(send.call_args.args[:2], ("DELETE", translator.ROBOT_RESERVATION_URL))
            self.assertIs(send.call_args.kwargs["idempotent"], True)
            self.assertEqual(send.call_args.kwargs["max_attempts"], 2)



    def test_run_exercise(self):
        exercise_id = "11111111"
        frames = [{"frame_index": 0, "nao_angles": [0.1] * 22}]
        with patch.object(translator.requests, "get", side_effect=[
            response(frames), response({"name": "Test exercise", "repetitions": 2}),
        ]), \
                patch.object(translator, "reserve_robot_for_run", return_value=None), \
                patch.object(translator, "release_robot_reservation", return_value=True), \
                patch.object(translator, "call_nao_set_pose", return_value={"success": True}) as nao:
            result = self.client.post(f"/exercise/{exercise_id}/run", json={})
            self.assertEqual(result.status_code, 202)
            run = self.wait_run_status(result.json["run_id"], "completed")
        self.assertEqual(run["playback"]["total_poses_sent"], 2)
        self.assertEqual(run["exercise_name"], "Test exercise")
        self.assertEqual(nao.call_count, 2)
        with patch.object(translator.requests, "get", return_value=response([], 404)):
            self.assertEqual(self.client.post("/exercise/deadbeef/run").status_code, 404)
        with patch.object(translator.requests, "get", return_value=response(frames)):
            self.assertEqual(self.client.post(f"/exercise/{exercise_id}/run", json={"repetitions": 0}).status_code, 400)
        self.assertEqual(self.client.post("/exercise/invalid-id/run").status_code, 400)
        with patch.dict(os.environ, {"HTTP_RETRY_BACKOFF_SECONDS": "0"}), \
                patch.object(translator.requests, "get", side_effect=requests.Timeout("config")):
            self.assertEqual(self.client.post(f"/exercise/{exercise_id}/run").status_code, 502)
        with patch.object(translator.requests, "get", side_effect=[
            response(frames), response({"name": "Test exercise"}),
        ]), \
                patch.object(translator, "reserve_robot_for_run", return_value=None), \
                patch.object(translator, "release_robot_reservation", return_value=True), \
                patch.object(translator, "call_nao_set_pose", side_effect=requests.Timeout("robot")):
            result = self.client.post(f"/exercise/{exercise_id}/run", json={"repetitions": 1})
            self.assertEqual(result.status_code, 202)
            run = self.wait_run_status(result.json["run_id"], "stopped")
        self.assertEqual(run["playback"]["results"][0]["status"], "error")

    def test_run_preserves_stored_sequence_with_repeated_frames(self):
        exercise_id = "11111111"
        frames = [
            {"frame_index": 1, "nao_angles": [0.1] * 22, "voice_lines": {"lang": "English"}},
            {"frame_index": 0, "nao_angles": [0.2] * 22},
            {"frame_index": 1, "nao_angles": [0.1] * 22},
        ]
        with patch.object(translator.requests, "get", side_effect=[
            response(frames), response({"name": "Test exercise"}),
        ]), \
                patch.object(translator, "reserve_robot_for_run", return_value=None), \
                patch.object(translator, "release_robot_reservation", return_value=True), \
                patch.object(translator, "call_nao_set_pose", return_value={"success": True}) as move, \
                patch.object(translator, "call_nao_voice_lines", return_value={"success": True}) as speak:
            result = self.client.post(f"/exercise/{exercise_id}/run", json={"repetitions": 1})
            self.assertEqual(result.status_code, 202)
            run = self.wait_run_status(result.json["run_id"], "completed")
        self.assertEqual([call.args[0] for call in move.call_args_list], [[0.1] * 22, [0.2] * 22, [0.1] * 22])
        speak.assert_called_once_with({"lang": "English"})
        self.assertEqual(run["playback"]["results"][0]["type"], "voice")

    def test_crud_proxies(self):
        cases = (
            ("get", "/exercise/list", "get", None),
            ("get", "/exercise/ex1", "get", None),
            ("get", "/exercise/ex1/frames", "get", None),
            ("delete", "/exercise/ex1", "delete", None),
            ("put", "/exercise/ex1/config", "put", {"name": "new"}),
            ("put", "/exercise/ex1/sequence", "put", {"frame_sequence": [0]}),
        )
        for method, path, upstream_method, body in cases:
            with self.subTest(path=path, method=method):
                with patch.object(translator.requests, upstream_method, return_value=response({"ok": True}, 202)) as upstream:
                    result = getattr(self.client, method)(path, json=body)
                self.assertEqual((result.status_code, result.json), (202, {"ok": True}))
                upstream.assert_called_once()
                with patch.object(translator.requests, upstream_method, return_value=response({"error": "missing"}, 404)):
                    missing = getattr(self.client, method)(path, json=body)
                self.assertEqual(missing.status_code, 404)
                with patch.dict(os.environ, {"HTTP_RETRY_BACKOFF_SECONDS": "0"}), \
                        patch.object(translator.requests, upstream_method, side_effect=requests.ConnectionError("down")):
                    unavailable = getattr(self.client, method)(path, json=body)
                self.assertEqual(unavailable.status_code, 502)
                self.assertEqual(unavailable.json["error"], "upstream service unavailable")
                self.assertIn("ConnectionError: down", unavailable.json["detail"])
