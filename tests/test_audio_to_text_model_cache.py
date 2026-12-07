"""The audio-to-text service must load the Whisper model once and reuse it."""
import base64
import os
import sys
import time
import types
import unittest
from unittest.mock import MagicMock, patch

from tests._support import ROOT, load_module

SERVICE_PATH = ROOT / "services/audioToTextConverter/text_from_audio_extractor_service.py"
AUDIO = "data:audio/webm;base64," + base64.b64encode(b"fake webm bytes").decode()


def fake_whisperx():
    module = types.ModuleType("whisperx")
    model = MagicMock(name="whisper_model")
    model.transcribe.return_value = {"segments": [{"text": " Ahoj"}, {"text": " robot"}], "language": "sk"}
    module.load_model = MagicMock(return_value=model)
    module.load_audio = MagicMock(return_value=[0.0] * 16)
    module.load_align_model = MagicMock(return_value=(MagicMock(name="align_model"), {"language": "sk"}))
    module.align = MagicMock(return_value={"segments": [], "word_segments": []})
    return module


class AudioToTextModelCache(unittest.TestCase):
    def setUp(self):
        self.whisperx = fake_whisperx()
        modules = patch.dict(sys.modules, {"whisperx": self.whisperx})
        modules.start()
        self.addCleanup(modules.stop)
        self.service = load_module("text_from_audio_extractor_service", SERVICE_PATH)
        self.service.app.config["TESTING"] = True
        self.client = self.service.app.test_client()

    def translate(self, **extra):
        return self.client.post("/translate/webm", json={"audio_file": AUDIO, "model": "large-v1", **extra})

    def test_model_loaded_once_for_repeated_requests(self):
        for _ in range(20):
            result = self.translate()
            self.assertEqual(result.status_code, 200)
            self.assertEqual(result.get_json()["translation"].split(), ["Ahoj", "robot"])
        self.whisperx.load_model.assert_called_once_with("large-v1", "cpu", compute_type="int8", language="sk")
        self.assertEqual(self.whisperx.load_model.return_value.transcribe.call_count, 20)

    def test_preloaded_model_reused_by_requests(self):
        self.assertEqual(self.client.get("/ready").status_code, 503)
        self.assertTrue(self.service._load_default_model_if_missing())
        self.assertEqual(self.client.get("/ready").status_code, 200)
        self.translate()
        self.translate()
        self.whisperx.load_model.assert_called_once_with("large-v1", "cpu", compute_type="int8", language="sk")

    def test_failed_preload_is_not_ready(self):
        self.whisperx.load_model.side_effect = RuntimeError("download failed")
        self.assertFalse(self.service._load_default_model_if_missing())
        result = self.client.get("/ready")
        self.assertEqual(result.status_code, 503)
        self.assertEqual(result.get_json(), {"ready": False, "error": "RuntimeError('download failed')"})

    def test_preload_retries_until_model_loads(self):
        model = self.whisperx.load_model.return_value
        self.whisperx.load_model.side_effect = [RuntimeError("download failed"), RuntimeError("again"), model]
        self.service.PRELOAD_RETRY_SECONDS = 0.01
        self.addCleanup(self.service._stop_preload.set)
        self.service.start_model_preload()
        deadline = time.monotonic() + 5
        while self.client.get("/ready").status_code != 200 and time.monotonic() < deadline:
            time.sleep(0.01)
        self.assertEqual(self.client.get("/ready").get_json(), {"ready": True, "model": ["large-v1", "cpu", "int8", "sk"]})
        self.assertEqual(self.whisperx.load_model.call_count, 3)

    def test_failed_request_load_restored_by_retry(self):
        self.translate()
        self.whisperx.load_model.side_effect = [RuntimeError("unknown model"), self.whisperx.load_model.return_value]
        with self.assertRaises(RuntimeError):
            self.translate(model="no-such-model")
        self.assertEqual(self.client.get("/ready").status_code, 503)
        self.assertTrue(self.service._load_default_model_if_missing())
        self.assertEqual(self.client.get("/ready").status_code, 200)

    def test_other_model_replaces_cached_one(self):
        self.translate()
        self.translate(model="base")
        self.translate(model="base")
        self.assertEqual(self.whisperx.load_model.call_count, 2)
        self.assertEqual(self.service._model_key, ("base", "cpu", "int8", "sk"))

    def test_align_model_loaded_once(self):
        for _ in range(3):
            self.assertEqual(self.translate(with_details=True).status_code, 200)
        self.whisperx.load_align_model.assert_called_once_with(language_code="sk", device="cpu")
        self.assertEqual(self.whisperx.align.call_count, 3)

    def test_temporary_audio_file_removed(self):
        paths = []
        self.whisperx.load_audio.side_effect = lambda path: paths.append(path) or [0.0]
        self.translate()
        self.translate()
        self.assertEqual(len(set(paths)), 2)
        for path in paths:
            self.assertFalse(os.path.exists(path))

    def test_missing_audio_rejected_without_loading_model(self):
        result = self.client.post("/translate/webm", json={"audio_file": ""})
        self.assertEqual(result.status_code, 400)
        self.whisperx.load_model.assert_not_called()


if __name__ == "__main__":
    unittest.main()
