#!/usr/bin/env python3
"""Control a choreography run through the translator API using terminal keys."""

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request

if os.name == "nt":
    import msvcrt
else:
    import select
    import termios
    import tty


KEYS = "1234567890"


class ApiError(Exception):
    """An API request failed or returned an invalid response."""


class ApiClient:
    def __init__(self, base_url):
        self.base_url = base_url.rstrip("/")

    def request(self, method, path, payload=None):
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        headers = {"Content-Type": "application/json"} if data is not None else {}
        request = urllib.request.Request(
            self.base_url + path, data=data, headers=headers, method=method
        )
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                body = response.read()
        except urllib.error.HTTPError as error:
            body = error.read()
            try:
                detail = json.loads(body).get(
                    "error", body.decode("utf-8", errors="replace")
                )
            except (ValueError, AttributeError):
                detail = body.decode("utf-8", errors="replace")
            raise ApiError(f"API returned HTTP {error.code}: {detail}") from error
        except urllib.error.URLError as error:
            raise ApiError(f"Could not reach API: {error.reason}") from error

        try:
            result = json.loads(body)
        except (ValueError, UnicodeDecodeError) as error:
            raise ApiError("API returned invalid JSON") from error
        if not isinstance(result, dict):
            raise ApiError("API returned an unexpected response")
        return result


def transition_for_key(snapshot, key):
    """Return the API-provided transition selected by a numeric key."""
    if key not in KEYS:
        return None
    transitions = snapshot.get("outgoing_transitions", [])
    index = KEYS.index(key)
    return transitions[index] if index < len(transitions) else None


def read_key(timeout):
    """Read one key immediately from a terminal, without requiring Enter."""
    if not sys.stdin.isatty():
        raise ApiError("Run this program in an interactive terminal")

    if os.name == "nt":
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if msvcrt.kbhit():
                key = msvcrt.getwch()
                if key in ("\x00", "\xe0"):
                    msvcrt.getwch()
                    return None
                return key
            time.sleep(0.01)
        return None

    descriptor = sys.stdin.fileno()
    previous = termios.tcgetattr(descriptor)
    try:
        tty.setraw(descriptor)
        readable, _, _ = select.select([sys.stdin], [], [], timeout)
        return sys.stdin.read(1) if readable else None
    finally:
        termios.tcsetattr(descriptor, termios.TCSADRAIN, previous)


def load_state_labels(client, choreography_id):
    graph = client.request("GET", f"/choreography/{choreography_id}")
    states = graph.get("states")
    if not isinstance(states, list):
        raise ApiError("Choreography API response did not contain a state list")

    labels = {}
    for state in states:
        if (not isinstance(state, dict) or not isinstance(state.get("id"), str)
                or not isinstance(state.get("label"), str)):
            raise ApiError("Choreography API response contained an invalid state")
        labels[state["id"]] = state["label"]
    return labels


def describe_snapshot(snapshot, state_labels):
    state_id = snapshot.get("state_id")
    state_label = state_labels.get(state_id, state_id)
    print(f"\nState: {state_label} [{state_id}] ({snapshot.get('status')})")
    transitions = snapshot.get("outgoing_transitions", [])
    if snapshot.get("status") != "waiting":
        print("Wait for the current state to finish.")
        return
    if not transitions:
        print("No outgoing transitions. Press q to stop.")
        return
    for key, transition in zip(KEYS, transitions):
        target = transition["to"]
        target_label = state_labels.get(target, target)
        print(f"  {key}: {transition.get('label', transition['id'])} -> {target_label} [{target}]")
    if len(transitions) > len(KEYS):
        print(f"  Only the first {len(KEYS)} transitions are assigned to number keys.")
    print("Press q to stop.")


def run(choreography_id, api_url, choreography_api_url):
    if not sys.stdin.isatty():
        raise ApiError("Run this program in an interactive terminal")

    state_labels = load_state_labels(ApiClient(choreography_api_url), choreography_id)
    client = ApiClient(api_url)
    snapshot = client.request("POST", f"/choreography/{choreography_id}/run")
    run_id = snapshot.get("run_id")
    if not isinstance(run_id, str) or not run_id:
        raise ApiError("API response did not contain a run_id")

    print(f"Started choreography run {run_id}.")
    print("Use the number keys shown for transitions; press q to stop.")
    last_view = None
    last_refresh = 0.0
    stop_requested = False
    try:
        while True:
            if time.monotonic() - last_refresh >= 0.5:
                snapshot = client.request("GET", f"/run/{run_id}")
                last_refresh = time.monotonic()
            if snapshot.get("status") == "stopped":
                print("Run stopped.")
                return 0
            view = (
                snapshot.get("state_id"),
                snapshot.get("status"),
                tuple(item.get("id") for item in snapshot.get("outgoing_transitions", [])),
            )
            if view != last_view:
                describe_snapshot(snapshot, state_labels)
                last_view = view

            key = read_key(0.1)
            if key is None:
                continue
            if key.lower() == "q" or key == "\x03":
                stop_requested = True
                snapshot = client.request("POST", f"/run/{run_id}/stop")
                print("Stop signal sent.")
                continue
            if key not in KEYS:
                continue

            # Refresh before selecting so a key always refers to the current state's
            # transitions, even if playback finished since the last display update.
            snapshot = client.request("GET", f"/run/{run_id}")
            transition = transition_for_key(snapshot, key)
            if snapshot.get("status") != "waiting":
                print("The run is not waiting for a transition.")
            elif transition is None:
                print(f"No transition is assigned to key {key} in this state.")
            else:
                snapshot = client.request(
                    "POST",
                    f"/run/{run_id}/signal",
                    {"transition_id": transition["id"]},
                )
                print(f"Sent transition: {transition.get('label', transition['id'])}")
    except KeyboardInterrupt:
        if stop_requested:
            print("\nStop was already requested.")
        else:
            try:
                client.request("POST", f"/run/{run_id}/stop")
                print("\nStop signal sent.")
            except ApiError as stop_error:
                print(
                    f"\nWarning: could not stop run {run_id}: {stop_error}. "
                    "The run may still be active.",
                    file=sys.stderr,
                )
        return 130
    except ApiError:
        if stop_requested:
            print(
                f"Warning: could not confirm stop for run {run_id}; "
                "the run may still be active.",
                file=sys.stderr,
            )
        else:
            try:
                client.request("POST", f"/run/{run_id}/stop")
                print(f"API request failed; sent a stop signal for run {run_id}.", file=sys.stderr)
            except ApiError as stop_error:
                print(
                    f"Warning: could not stop run {run_id}: {stop_error}. "
                    "The run may still be active.",
                    file=sys.stderr,
                )
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("choreography_id", help="ID of the choreography to start")
    parser.add_argument(
        "--api-url",
        default=os.environ.get("TRANSLATOR_API_URL", "http://localhost:7000"),
        help="translator API base URL (default: %(default)s)",
    )
    parser.add_argument(
        "--choreography-api-url",
        default=os.environ.get("CHOREOGRAPHY_API_URL", "http://localhost:7001"),
        help="choreography API base URL (default: %(default)s)",
    )
    args = parser.parse_args()
    try:
        return run(args.choreography_id, args.api_url, args.choreography_api_url)
    except ApiError as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
