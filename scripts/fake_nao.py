#!/usr/bin/env python3
# stack with simulated NAO, flags become NAO_FAKE_* variables of naoRobotAPI
import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "naoRobotAPI"))

from fake_nao import config  # noqa: E402

COMPOSE = ["docker", "compose", "-f", "docker-compose.dev.yml"]
# compose passes it to naorobotapi as env_file
ENV_FILE = ROOT / ".env"


# NAO_FAKE_OVERHEAT_JOINT -> --overheat-joint
def option(flag):
    return "--" + flag[len("NAO_FAKE_"):].lower().replace("_", "-")


def default_text(value):
    if isinstance(value, bool):
        return "1" if value else "0"
    return "%g" % value if isinstance(value, float) else str(value)


def build_parser():
    parser = argparse.ArgumentParser(
        description="Start the stack with the simulated NAO robot instead of a real one or Choregraphe. "
                    "Settings come from a config file and single flags on top of it, "
                    "see services/naoRobotAPI/README.md.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="examples:\n"
               "  python3 scripts/fake_nao.py\n"
               "  python3 scripts/fake_nao.py --battery 20 --overheat constant\n"
               "  python3 scripts/fake_nao.py --config fast --fail-rate 0.3\n"
               "\nrobot commands are printed in the service log: make dev-logs-nao-robot-api",
    )
    parser.add_argument(
        "--config", metavar="NAME|FILE",
        help="ready config (%s) or a file with NAO_FAKE_*=value lines" % ", ".join(config.available_configs()),
    )
    for flag, _, default, _, meaning in config.SETTINGS:
        parser.add_argument(option(flag), dest=flag, metavar="VALUE",
                            # argparse formats help with %, literal % doubled
                            help="%s (default %s)" % (meaning.replace("%", "%%"), default_text(default)))
    parser.add_argument("--no-build", action="store_true", help="use existing images")
    parser.add_argument("--dry-run", action="store_true", help="print settings and command without starting")
    return parser


# config file first, flags on top
def settings(args):
    values = {}
    if args.config:
        values.update(config.read_file(config.config_path(args.config)))
    values.update((flag, getattr(args, flag)) for flag in config.FLAGS if getattr(args, flag) is not None)
    return values


# NAO_FAKE_* of .env, read like compose: quoted value ends at closing quote, unquoted at whitespace and #
def env_file_values(path):
    values = {}
    if not path.is_file():
        return values
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line.startswith("export "):
            line = line[len("export "):].lstrip()
        key, separator, value = line.partition("=")
        key, value = key.strip(), value.strip()
        if not separator or not key.startswith("NAO_FAKE"):
            continue
        closing = value.find(value[0], 1) if value[:1] in ("\"", "'") else -1
        if closing > 0:
            # after closing quote only comment may follow
            value = value[1:closing]
        else:
            value = re.split(r"\s#", value, 1)[0].strip()
        values[key] = value
    return values


# compose environment wins over NAO_FAKE_* from .env
def override(values):
    environment = dict(values, NAO_FAKE="1")
    lines = ["services:", "  naorobotapi:", "    environment:"]
    lines += ["      %s: %s" % (key, json.dumps(str(value))) for key, value in sorted(environment.items())]
    return "\n".join(lines) + "\n"


def main(argv=None):
    args = build_parser().parse_args(argv)
    try:
        values = settings(args)
        # container gets .env with these values on top, so check and describe exactly that, typo reported before build
        described = config.load(dict(env_file_values(ENV_FILE), **values)).describe()
    except ValueError as error:
        print("Error: %s" % error, file=sys.stderr)
        return 2
    print("Simulated NAO: %s" % described)
    command = COMPOSE + ["-f", "<settings>", "up", "-d"] + ([] if args.no_build else ["--build"])
    if args.dry_run:
        print(override(values) + " ".join(command))
        return 0

    with tempfile.NamedTemporaryFile("w", suffix=".yml", prefix="fake-nao-", delete=False) as file:
        file.write(override(values))
    try:
        command[command.index("<settings>")] = file.name
        result = subprocess.run(command, cwd=ROOT).returncode
    except FileNotFoundError:
        print("Error: docker not found, install Docker with Compose", file=sys.stderr)
        return 2
    finally:
        os.unlink(file.name)
    if result == 0:
        print("\nWeb: http://localhost:8090, robot commands: make dev-logs-nao-robot-api")
    return result


if __name__ == "__main__":
    raise SystemExit(main())
