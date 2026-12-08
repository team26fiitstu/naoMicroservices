import os
import json
import math
import requests
from flask import Blueprint, request, jsonify, send_file
import io
from jsonschema import ValidationError

from app.storage import (
    SOURCES,
    exercise_exists,
    create_exercise,
    get_exercise,
    list_exercises,
    delete_exercise,
    update_config,
    update_sequence,
    get_frames,
    get_frame,
    update_frame,
    add_frame,
    insert_frame,
    delete_frame,
    save_frame_image,
    get_frame_image,
)
from app.choreography import choreographies_using
from app import idempotency
from runtime_config import service_host
from http_retry import request_with_retries

VOICE_COMMAND_API_URL = "http://%s:8000" % service_host("voicecommandapi")
exercise_bp = Blueprint("exercise", __name__, url_prefix="/exercise")


@exercise_bp.errorhandler(ValidationError)
def invalid_exercise_config(error):
    return jsonify({"error": "invalid exercise config", "detail": error.message}), 400


def _is_seconds(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and value >= 0


def validate_video_range(value):
    """Optional {"start", "end"} in seconds, end None means until video end."""
    if value is None:
        return None
    if not isinstance(value, dict):
        raise ValueError("'video_range' must be an object")
    start, end = value.get("start"), value.get("end")
    if not _is_seconds(start):
        raise ValueError("'video_range.start' must be a non-negative number")
    if end is not None and (not _is_seconds(end) or end <= start):
        raise ValueError("'video_range.end' must be null or a number greater than start")
    return {"start": start, "end": end}


# ---------------------------------------------------------------------------
# POST /exercise/create
# Accepts either:
#   a) application/json:
#      {"name": "Arm Wave", "frames": [...], "pose_engine": "mediapipe",
#       "video_range": {"start": 2.0, "end": 5.5}}
#
#   b) multipart/form-data:
#      name        — string
#      frames      — JSON string
#      pose_engine — string (optional)
#      video_range — JSON string (optional)
#      source      — "video", "image" or "poses" (optional)
#      media       — file (optional)
#
# Optional header Idempotency-Key: a repeated request with the same key returns
# the exercise created by the first one (200, Idempotent-Replayed: true)
# instead of creating a duplicate. The same key with a different body is 409.
# ---------------------------------------------------------------------------
@exercise_bp.route("/create", methods=["POST"])
def create():
    if request.content_type and "multipart/form-data" in request.content_type:
        name = request.form.get("name")
        frames_raw = request.form.get("frames")
        pose_engine = request.form.get("pose_engine", "mediapipe")
        video_range_raw = request.form.get("video_range")
        source = request.form.get("source")

        if not name:
            return jsonify({"error": "'name' is required"}), 400
        if not frames_raw:
            return jsonify({"error": "'frames' is required"}), 400
        try:
            frames = json.loads(frames_raw)
        except json.JSONDecodeError:
            return jsonify({"error": "'frames' must be valid JSON"}), 400
        try:
            video_range = None if video_range_raw is None else json.loads(video_range_raw)
        except json.JSONDecodeError:
            return jsonify({"error": "'video_range' must be valid JSON"}), 400

        media_bytes = None
        media_ext = ".bin"
        if "media" in request.files:
            f = request.files["media"]
            media_bytes = f.read()
            _, media_ext = os.path.splitext(f.filename)
            if not media_ext:
                media_ext = ".bin"
    else:
        data = request.get_json(silent=True)
        if not data:
            return jsonify({"error": "JSON body or multipart/form-data required"}), 400
        name = data.get("name")
        frames = data.get("frames")
        pose_engine = data.get("pose_engine", "mediapipe")
        video_range = data.get("video_range")
        source = data.get("source")
        media_bytes = None
        media_ext = ".bin"

    if not name:
        return jsonify({"error": "'name' is required"}), 400
    if not isinstance(frames, list) or len(frames) == 0:
        return jsonify({"error": "'frames' must be a non-empty list"}), 400
    try:
        video_range = validate_video_range(video_range)
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    if source is not None and source not in SOURCES:
        return jsonify({"error": f"'source' must be one of {', '.join(SOURCES)}"}), 400

    fields = dict(
        name=name,
        frames=frames,
        pose_engine=pose_engine,
        media_bytes=media_bytes,
        media_ext=media_ext,
        video_range=video_range,
        source=source,
    )
    key = request.headers.get("Idempotency-Key")
    if key is None:
        return jsonify(create_exercise(**fields)), 201
    if not idempotency.valid_key(key):
        return jsonify({"error": f"'Idempotency-Key' must be 1-{idempotency.MAX_KEY_LENGTH} printable characters"}), 400

    fingerprint = idempotency.request_fingerprint(**fields)
    with idempotency.locked():
        try:
            existing_id = idempotency.find_exercise(key, fingerprint)
        except idempotency.IdempotencyKeyReused:
            return jsonify({"error": "'Idempotency-Key' was already used for a different request"}), 409
        if existing_id is not None:
            result = jsonify(get_exercise(existing_id))
            result.headers["Idempotent-Replayed"] = "true"
            return result, 200
        config = create_exercise(**fields)
        idempotency.remember(key, fingerprint, config["id"])
    return jsonify(config), 201


# ---------------------------------------------------------------------------
# GET /exercise/list
# ---------------------------------------------------------------------------
@exercise_bp.route("/list", methods=["GET"])
def list_all():
    return jsonify(list_exercises()), 200


# ---------------------------------------------------------------------------
# GET /exercise/<id>
# ---------------------------------------------------------------------------
@exercise_bp.route("/<exercise_id>", methods=["GET"])
def get(exercise_id):
    if not exercise_exists(exercise_id):
        return jsonify({"error": f"Exercise '{exercise_id}' not found"}), 404
    return jsonify(get_exercise(exercise_id)), 200


# ---------------------------------------------------------------------------
# DELETE /exercise/<id>
# ---------------------------------------------------------------------------
@exercise_bp.route("/<exercise_id>", methods=["DELETE"])
def delete(exercise_id):
    if not exercise_exists(exercise_id):
        return jsonify({"error": f"Exercise '{exercise_id}' not found"}), 404

    used_by = choreographies_using(exercise_id)
    if used_by:
        return jsonify({
            "error": f"Exercise '{exercise_id}' is used in one or more choreographies and cannot be deleted",
            "choreographies": used_by,
        }), 409

    delete_exercise(exercise_id)
    return jsonify({"deleted": exercise_id}), 200


# ---------------------------------------------------------------------------
# PUT /exercise/<id>/config
# Body (JSON): {"name": "...", "repetitions": 3}  (both optional)
# ---------------------------------------------------------------------------
@exercise_bp.route("/<exercise_id>/config", methods=["PUT"])
def patch_config(exercise_id):
    if not exercise_exists(exercise_id):
        return jsonify({"error": f"Exercise '{exercise_id}' not found"}), 404

    data = request.get_json(silent=True) or {}
    name = data.get("name")
    repetitions = data.get("repetitions")
    calories = data.get("calories")
    description = data.get("description")

    if repetitions is not None:
        if not isinstance(repetitions, int) or repetitions < 1:
            return jsonify({"error": "'repetitions' must be a positive integer"}), 400
    if calories is not None:
        try:
            calories = float(calories)
        except (TypeError, ValueError):
            return jsonify({"error": "'calories' must be a number"}), 400
    if description is not None:
        description = str(description)[:500]

    cfg = update_config(exercise_id, name=name, repetitions=repetitions, calories=calories, description=description)
    return jsonify(cfg), 200


# ---------------------------------------------------------------------------
# GET /exercise/<id>/frames
# Returns frames in frame_sequence order
# ---------------------------------------------------------------------------
@exercise_bp.route("/<exercise_id>/frames", methods=["GET"])
def get_frames_route(exercise_id):
    if not exercise_exists(exercise_id):
        return jsonify({"error": f"Exercise '{exercise_id}' not found"}), 404
    try:
        frames = get_frames(exercise_id)
    except FileNotFoundError as e:
        return jsonify({"error": str(e)}), 404
    return jsonify(frames), 200


# ---------------------------------------------------------------------------
# PUT /exercise/<id>/sequence
# Body (JSON): {"frame_sequence": [0, 2, 1, 2, 0]}
# ---------------------------------------------------------------------------
@exercise_bp.route("/<exercise_id>/sequence", methods=["PUT"])
def patch_sequence(exercise_id):
    if not exercise_exists(exercise_id):
        return jsonify({"error": f"Exercise '{exercise_id}' not found"}), 404

    data = request.get_json(silent=True)
    if not data or "frame_sequence" not in data:
        return jsonify({"error": "'frame_sequence' is required"}), 400

    seq = data["frame_sequence"]
    if not isinstance(seq, list):
        return jsonify({"error": "'frame_sequence' must be a list of integers"}), 400

    try:
        cfg = update_sequence(exercise_id, seq)
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    return jsonify(cfg), 200


# ---------------------------------------------------------------------------
# GET /exercise/<id>/frame/<idx>
# ---------------------------------------------------------------------------
@exercise_bp.route("/<exercise_id>/frame/<int:frame_index>", methods=["GET"])
def get_frame_route(exercise_id, frame_index):
    if not exercise_exists(exercise_id):
        return jsonify({"error": f"Exercise '{exercise_id}' not found"}), 404
    try:
        frame = get_frame(exercise_id, frame_index)
    except FileNotFoundError as e:
        return jsonify({"error": str(e)}), 404
    return jsonify(frame), 200


# ---------------------------------------------------------------------------
# PUT /exercise/<id>/frame/<idx>
# Body (JSON): {"nao_angles": [...], "keypoints": {...}}  (both optional)
# ---------------------------------------------------------------------------
@exercise_bp.route("/<exercise_id>/frame/<int:frame_index>", methods=["PUT"])
def put_frame(exercise_id, frame_index):
    if not exercise_exists(exercise_id):
        return jsonify({"error": f"Exercise '{exercise_id}' not found"}), 404

    data = request.get_json(silent=True) or {}
    nao_angles = data.get("nao_angles")
    keypoints = data.get("keypoints")

    if nao_angles is None and keypoints is None:
        return jsonify({"error": "provide 'nao_angles' and/or 'keypoints'"}), 400

    try:
        frame = update_frame(exercise_id, frame_index, nao_angles=nao_angles, keypoints=keypoints)
    except FileNotFoundError as e:
        return jsonify({"error": str(e)}), 404
    return jsonify(frame), 200


# ---------------------------------------------------------------------------
# POST /exercise/<id>/frame
# Body (JSON): {"keypoints": {...}, "nao_angles": [...]}
# ---------------------------------------------------------------------------
@exercise_bp.route("/<exercise_id>/frame", methods=["POST"])
def post_frame(exercise_id):
    if not exercise_exists(exercise_id):
        return jsonify({"error": f"Exercise '{exercise_id}' not found"}), 404

    data = request.get_json(silent=True)
    if not data:
        return jsonify({"error": "JSON body required"}), 400

    keypoints = data.get("keypoints")
    nao_angles = data.get("nao_angles")

    if keypoints is None or nao_angles is None:
        return jsonify({"error": "'keypoints' and 'nao_angles' are required"}), 400

    frame = add_frame(exercise_id, keypoints=keypoints, nao_angles=nao_angles)
    return jsonify(frame), 201


# ---------------------------------------------------------------------------
# POST /exercise/<id>/frame/from_pose
# Body (JSON): {"pose_name": "wave", "position": 2}
# Looks up pose from voiceCommandAPI and inserts it at the given position.
# ---------------------------------------------------------------------------
@exercise_bp.route("/<exercise_id>/frame/from_pose", methods=["POST"])
def insert_frame_from_pose(exercise_id):
    if not exercise_exists(exercise_id):
        return jsonify({"error": f"Exercise '{exercise_id}' not found"}), 404

    data = request.get_json(silent=True) or {}
    pose_name = data.get("pose_name")
    position = data.get("position")

    if not pose_name:
        return jsonify({"error": "'pose_name' is required"}), 400
    if position is None:
        return jsonify({"error": "'position' is required (integer index in frame sequence)"}), 400

    try:
        position = int(position)
    except (ValueError, TypeError):
        return jsonify({"error": "'position' must be an integer"}), 400

    try:
        resp = request_with_retries("GET", f"{VOICE_COMMAND_API_URL}/pose/{pose_name}", timeout=10)
        if resp.status_code == 404:
            return jsonify(resp.json()), 400
        resp.raise_for_status()
        pose = resp.json()
    except requests.RequestException as e:
        return jsonify({"error": "failed to reach voiceCommandAPI", "detail": str(e)}), 502

    try:
        frame = insert_frame(
            exercise_id,
            position=position,
            keypoints={"pose_name": pose["name"]},
            nao_angles=pose["angles"],
        )
    except FileNotFoundError as e:
        return jsonify({"error": str(e)}), 404

    return jsonify({
        "frame": frame,
        "pose_name": pose["name"],
        "description": pose["description"],
        "inserted_at_position": position,
    }), 201


# ---------------------------------------------------------------------------
# GET /exercise/<id>/frame/<idx>/image  — returns PNG image for that frame
# ---------------------------------------------------------------------------
@exercise_bp.route("/<exercise_id>/frame/<int:frame_index>/image", methods=["GET"])
def get_frame_image_route(exercise_id, frame_index):
    if not exercise_exists(exercise_id):
        return jsonify({"error": f"Exercise '{exercise_id}' not found"}), 404
    try:
        image_bytes = get_frame_image(exercise_id, frame_index)
    except FileNotFoundError as e:
        return jsonify({"error": str(e)}), 404
    return send_file(io.BytesIO(image_bytes), mimetype="image/png")


# ---------------------------------------------------------------------------
# POST /exercise/<id>/frame/<idx>/image  — upload PNG image for that frame
# ---------------------------------------------------------------------------
@exercise_bp.route("/<exercise_id>/frame/<int:frame_index>/image", methods=["POST"])
def upload_frame_image_route(exercise_id, frame_index):
    if not exercise_exists(exercise_id):
        return jsonify({"error": f"Exercise '{exercise_id}' not found"}), 404
    if "image" not in request.files:
        return jsonify({"error": "image file is required (field 'image')"}), 400
    image_bytes = request.files["image"].read()
    save_frame_image(exercise_id, frame_index, image_bytes)
    return jsonify({"saved": True, "exercise_id": exercise_id, "frame_index": frame_index}), 201


# ---------------------------------------------------------------------------
# DELETE /exercise/<id>/frame/<idx>
# ---------------------------------------------------------------------------
@exercise_bp.route("/<exercise_id>/frame/<int:frame_index>", methods=["DELETE"])
def del_frame(exercise_id, frame_index):
    if not exercise_exists(exercise_id):
        return jsonify({"error": f"Exercise '{exercise_id}' not found"}), 404
    try:
        cfg = delete_frame(exercise_id, frame_index)
    except FileNotFoundError as e:
        return jsonify({"error": str(e)}), 404
    return jsonify(cfg), 200
