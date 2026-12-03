# -*- coding: utf-8 -*-
"""HTTP route for the read-only robot status."""
import json

from flask import Blueprint

from . import status

status_api = Blueprint("status_api", __name__)


@status_api.route("/status", methods=["GET"])
def robot_status():
    # Always 200: an unreachable robot is a valid status (connected is False).
    return json.dumps(status.read_status()), 200, {"content-type": "application/json"}
