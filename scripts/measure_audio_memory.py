#!/usr/bin/env python3
"""Send N /translate/webm requests and print the container's memory after each.

Memory is read from the container's cgroup (memory.current, or memory.peak
for the high-water mark), the same counter the OOM killer uses.

    # docker compose
    python scripts/measure_audio_memory.py --docker <container> --url http://localhost:9901
    # Kubernetes (after `kubectl port-forward deploy/audio-to-text-converter-deployment 9901`)
    python scripts/measure_audio_memory.py --pod <pod> --url http://localhost:9901
"""
import argparse
import base64
import json
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

DEFAULT_AUDIO = Path(__file__).resolve().parents[1] / "services/audioToTextConverter/helper.webm"
CGROUP_FILES = {
    "current": ("/sys/fs/cgroup/memory.current", "/sys/fs/cgroup/memory/memory.usage_in_bytes"),
    "peak": ("/sys/fs/cgroup/memory.peak", "/sys/fs/cgroup/memory/memory.max_usage_in_bytes"),
}


def read_cgroup(exec_prefix, kind):
    for path in CGROUP_FILES[kind]:
        result = subprocess.run([*exec_prefix, "cat", path], capture_output=True, text=True)
        if result.returncode == 0 and result.stdout.strip().isdigit():
            return int(result.stdout.strip())
    return None


def mib(value):
    return "n/a" if value is None else f"{value / 2**20:8.0f} MiB"


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--docker", metavar="CONTAINER")
    target.add_argument("--pod", metavar="POD")
    parser.add_argument("--namespace", "-n", default=None)
    parser.add_argument("--url", default="http://localhost:9901")
    parser.add_argument("--requests", type=int, default=20)
    parser.add_argument("--audio", type=Path, default=DEFAULT_AUDIO)
    parser.add_argument("--model", default="large-v1", help="model the web client sends")
    args = parser.parse_args()

    if args.docker:
        exec_prefix = ["docker", "exec", args.docker]
    else:
        exec_prefix = ["kubectl", "exec", args.pod] + (["-n", args.namespace] if args.namespace else []) + ["--"]

    payload = json.dumps({
        "audio_file": "data:audio/webm;base64," + base64.b64encode(args.audio.read_bytes()).decode(),
        "model": args.model,
    }).encode()

    print(f"{'request':>7}  {'status':>6}  {'seconds':>7}  {'current':>12}  {'peak':>12}")
    print(f"{'before':>7}  {'':>6}  {'':>7}  {mib(read_cgroup(exec_prefix, 'current')):>12}  "
          f"{mib(read_cgroup(exec_prefix, 'peak')):>12}")
    failures = 0
    for number in range(1, args.requests + 1):
        started = time.monotonic()
        request = urllib.request.Request(f"{args.url}/translate/webm", data=payload,
                                         headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(request, timeout=600) as response:
                status = response.status
        except Exception as exc:  # an OOM-killed container drops the connection
            status = type(exc).__name__[:6]
            failures += 1
        elapsed = time.monotonic() - started
        print(f"{number:>7}  {status:>6}  {elapsed:7.1f}  {mib(read_cgroup(exec_prefix, 'current')):>12}  "
              f"{mib(read_cgroup(exec_prefix, 'peak')):>12}", flush=True)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
