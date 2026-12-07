#!/usr/bin/env python3
"""
text_from_audio_extractor_service.py

Flask microservice that:
    - /translate/<audio_format>: extracts audio as text from audio file.

The Whisper model is loaded once (in the background at startup, or on the
first request) and reused by every request. Only one transcription model and
one alignment model are kept in memory at a time.
"""

import os
from dotenv import load_dotenv

# Load only the repository root file; container environment takes precedence.
load_dotenv(os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".env")))

import base64
import gc
import tempfile
import threading

import flask_cors
import whisperx
from flask import Flask, request, jsonify



# =========================
# CONFIG
# =========================

app = Flask(__name__,
            static_url_path="",
    static_folder="web/static",
    template_folder="web/templates",
)

flask_cors.CORS(app)

# The web client (useDictation.ts) asks for large-v1, so it is the default.
DEFAULT_MODEL = os.getenv("WHISPER_MODEL", "large-v1")
DEFAULT_DEVICE = os.getenv("WHISPER_DEVICE", "cpu")
DEFAULT_COMPUTE_TYPE = os.getenv("WHISPER_COMPUTE_TYPE", "int8")
DEFAULT_LANGUAGE = os.getenv("WHISPER_LANGUAGE", "sk")
PRELOAD_MODEL = os.getenv("WHISPER_PRELOAD", "true").strip().lower() not in ("0", "false", "no")


# =========================
# MODEL CACHE
# =========================

# Guards the cached models and serialises inference: the whisperx pipeline is
# not thread-safe, and parallel transcriptions would multiply peak memory.
_inference_lock = threading.Lock()
_model = None
_model_key = None
_align_model = None
_align_key = None
_preload_finished = threading.Event()


def _get_model(model_name, device, compute_type, language):
    """Return the cached transcription model, loading it only when the
    requested configuration differs from the cached one. Caller holds
    _inference_lock."""
    global _model, _model_key
    key = (model_name, device, compute_type, language)
    if _model_key != key:
        # Drop the old model before loading the next one, so two never coexist.
        _model, _model_key = None, None
        gc.collect()
        print(f"Loading Whisper model {key}...")
        _model = whisperx.load_model(model_name, device, compute_type=compute_type, language=language)
        _model_key = key
        print(f"Whisper model {key} loaded.")
    return _model


def _get_align_model(language_code, device):
    """Return the cached alignment model and its metadata. Caller holds
    _inference_lock."""
    global _align_model, _align_key
    key = (language_code, device)
    if _align_key != key:
        _align_model, _align_key = None, None
        gc.collect()
        _align_model = whisperx.load_align_model(language_code=language_code, device=device)
        _align_key = key
    return _align_model


def _preload_default_model():
    try:
        with _inference_lock:
            _get_model(DEFAULT_MODEL, DEFAULT_DEVICE, DEFAULT_COMPUTE_TYPE, DEFAULT_LANGUAGE)
    except Exception as exc:  # the first request retries the load
        print(f"Preloading the Whisper model failed: {exc!r}")
    finally:
        _preload_finished.set()


def start_model_preload():
    """Load the default model in the background, so /test answers (and the
    liveness probe passes) while a large model is still downloading."""
    if not PRELOAD_MODEL:
        _preload_finished.set()
        return
    threading.Thread(target=_preload_default_model, name="whisper-preload", daemon=True).start()


# =========================
# ROUTES
# =========================

@app.route("/test", methods=["GET"])
def test():
    return "NAO Pose Service is running."


@app.route("/ready", methods=["GET"])
def ready():
    if _preload_finished.is_set():
        return jsonify({"ready": True, "model": _model_key}), 200
    return jsonify({"ready": False}), 503


def extract_text_from_audio(request):
    """
    Accepts JSON with a base64-encoded audio file ("audio_file") and optional
    Whisper settings, and returns the recognised text.
    """
    audio_and_metadata = request.get_json(silent=True)
    if not audio_and_metadata:
        return jsonify({"error": "No file and metadata to translate provided"}), 400

    device = audio_and_metadata.get("device", DEFAULT_DEVICE)
    audio_in_base64 = audio_and_metadata.get("audio_file", "")
    if "base64," in audio_in_base64:
        audio_in_base64 = audio_in_base64.split("base64,")[1]
    audio_file = base64.b64decode(audio_in_base64)
    audio_path = audio_and_metadata.get("audio_path", None)
    if not audio_file and not audio_path:
        return jsonify({"error": "No file to translate provided"}), 400
    batch_size = int(audio_and_metadata.get("batch_size", 16))  # reduce if low on GPU mem
    compute_type = audio_and_metadata.get("compute_type", DEFAULT_COMPUTE_TYPE)
    model_name = audio_and_metadata.get("model", DEFAULT_MODEL)
    language = audio_and_metadata.get("language", DEFAULT_LANGUAGE)
    with_details = audio_and_metadata.get("with_details", False)
    print(f"Transcribing {len(audio_file)} bytes: model={model_name}, device={device}, "
          f"compute_type={compute_type}, language={language}, with_details={with_details}")

    # A unique file per request: concurrent requests must not overwrite each other.
    fd, helper_audio_path = tempfile.mkstemp(suffix=".webm")
    try:
        with os.fdopen(fd, "wb") as file:
            file.write(audio_file)
        audio = whisperx.load_audio(helper_audio_path)
    finally:
        os.remove(helper_audio_path)

    with _inference_lock:
        model = _get_model(model_name, device, compute_type, language)
        result = model.transcribe(audio, batch_size=batch_size)
        translation = " ".join(segment["text"] for segment in result["segments"]).strip()

        if with_details:
            model_a, metadata = _get_align_model(result["language"], device)
            result = whisperx.align(result["segments"], model_a, metadata, audio, device, return_char_alignments=False)

    return jsonify({"translation": translation, "details": result}), 200




# =========================
# EXERCISE CRUD PROXIES
# =========================

@app.route("/translate/<audio_format>", methods=["POST"])
def exercise_list(audio_format):
    if audio_format == "webm":
        response, response_code = extract_text_from_audio(request)
        return response, response_code
    raise Exception("Not supported audio format to process")


# =========================
# ENTRY POINT
# =========================

if __name__ == "__main__":
    start_model_preload()
    app.run(host="0.0.0.0", port=9901, debug=False)
