#!/usr/bin/env python3
"""
voiceCommandAPI – server.py

Receives a preset voice command name from the frontend and executes
the corresponding predefined pose on the NAO robot.

Routes:
  GET  /commands          – list all supported command names and aliases
  POST /command           – execute a command  { "command": "<name>" }
  GET  /llm/status        – whether LLM features are configured
  POST /llm/voice-commands       – interpret spoken pose names
  POST /llm/edit-command         – interpret a spoken frame edit
  POST /llm/exercise-description – describe exercise joint data
  POST /llm/calorie-estimate     – estimate calories from exercise joint data
  GET  /                  – health check
"""

import os
from dotenv import load_dotenv

# Load only the repository root file; container environment takes precedence.
load_dotenv(os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".env")))

import requests
from flask import Flask, request, jsonify, send_from_directory
import flask_cors

from pose_registry import resolve, list_commands
from runtime_config import service_host
from http_retry import request_with_retries
from llm_client import complete_json, LlmError
from llm_prompts import build_messages, validate_result

NAO_SET_POSE_URL = "http://%s:5000/setting_pose/setPose" % service_host("naorobotapi")

IMAGES_DIR = os.path.join(os.path.dirname(__file__), "images")

app = Flask(__name__)
flask_cors.CORS(app)


# ------------------------------------------------------------------ #
# Health check                                                        #
# ------------------------------------------------------------------ #

@app.route("/", methods=["GET"])
def health():
    return "OK", 200, {"content-type": "text/plain"}


@app.route("/llm/status", methods=["GET"])
def llm_status():
    # A configured key does not guarantee that the provider can complete a request.
    return jsonify({"configured": bool(os.environ.get("LLM_API_KEY", "").strip())}), 200, {"Cache-Control": "no-store"}


def _llm_response(task):
    body = request.get_json(silent=True)
    try:
        system, user = build_messages(task, body)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    try:
        result = validate_result(task, complete_json(system, user), body)
    except LlmError as exc:
        return jsonify({"error": str(exc)}), exc.status_code
    except ValueError:
        return jsonify({"error": "LLM provider returned an invalid response"}), 502
    return jsonify(result)


@app.route("/llm/voice-commands", methods=["POST"])
def llm_voice_commands():
    return _llm_response("voice_commands")


@app.route("/llm/edit-command", methods=["POST"])
def llm_edit_command():
    return _llm_response("edit_command")


@app.route("/llm/exercise-description", methods=["POST"])
def llm_exercise_description():
    return _llm_response("exercise_description")


@app.route("/llm/calorie-estimate", methods=["POST"])
def llm_calorie_estimate():
    return _llm_response("calorie_estimate")


# ------------------------------------------------------------------ #
# Get a single pose (angles + description, no robot call)            #
# ------------------------------------------------------------------ #

@app.route("/pose/<pose_name>", methods=["GET"])
def get_pose(pose_name):
    """Return angles and description for a named pose without executing it."""
    try:
        name, pose = resolve(pose_name)
    except KeyError:
        available = list_commands()
        return jsonify({
            "error": f"unknown pose '{pose_name}'",
            "available_commands": available["commands"],
            "available_aliases": available["aliases"],
        }), 404

    return jsonify({
        "name": name,
        "description": pose["description"],
        "angles": pose["angles"],
    }), 200


# ------------------------------------------------------------------ #
# Serve pose image                                                    #
# ------------------------------------------------------------------ #

@app.route("/pose/<pose_name>/image", methods=["GET"])
def get_pose_image(pose_name):
    """Return the PNG image for a named pose, or 404 if not available."""
    filename = f"{pose_name}.png"
    if not os.path.isfile(os.path.join(IMAGES_DIR, filename)):
        return jsonify({"error": f"no image for pose '{pose_name}'"}), 404
    return send_from_directory(IMAGES_DIR, filename, mimetype="image/png")


# ------------------------------------------------------------------ #
# List available commands                                             #
# ------------------------------------------------------------------ #

@app.route("/commands", methods=["GET"])
def get_commands():
    """Return all supported command names and their aliases."""
    data = list_commands()
    # attach descriptions so the frontend can display them
    from pose_registry import POSES
    data["descriptions"] = {k: v["description"] for k, v in POSES.items()}
    return jsonify(data), 200


# ------------------------------------------------------------------ #
# Execute a command                                                   #
# ------------------------------------------------------------------ #

@app.route("/command", methods=["POST"])
def execute_command():
    """
    Body (JSON):
        { "command": "<command_name>" }

    Response (200):
        {
            "command": "<resolved_name>",
            "description": "...",
            "nao_response": { ... }
        }

    Errors:
        400 – missing or unknown command
        502 – NAO API unreachable
    """
    body = request.get_json(force=True, silent=True) or {}
    command_input = body.get("command", "").strip()

    if not command_input:
        return jsonify({"error": "field 'command' is required"}), 400

    try:
        pose_name, pose = resolve(command_input)
    except KeyError:
        from pose_registry import list_commands
        available = list_commands()
        return jsonify({
            "error": f"unknown command '{command_input}'",
            "available_commands": available["commands"],
            "available_aliases": available["aliases"],
        }), 400

    try:
        resp = request_with_retries(
            "POST",
            NAO_SET_POSE_URL,
            json={"angles": pose["angles"]},
            timeout=15,
            idempotent=False,  # a retry could move the robot twice
        )
        if resp.status_code == 409:
            return jsonify({"error": "robot is reserved by a choreography run", "command": pose_name}), 409
        resp.raise_for_status()
        nao_response = resp.json()
    except requests.RequestException as exc:
        return jsonify({
            "error": "failed to reach NAO robot API",
            "detail": str(exc),
            "command": pose_name,
        }), 502

    return jsonify({
        "command": pose_name,
        "description": pose["description"],
        "nao_response": nao_response,
    }), 200


# ------------------------------------------------------------------ #
# Entry point                                                         #
# ------------------------------------------------------------------ #

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8000))
    debug = os.environ.get("FLASK_ENV", "production") == "development"
    app.run(host="0.0.0.0", port=port, debug=debug)
