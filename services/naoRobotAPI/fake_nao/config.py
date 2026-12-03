# settings: defaults, then NAO_FAKE_CONFIG file, then single NAO_FAKE_* flags
import io
import os

from fake_nao.robot import JOINTS

CONFIG_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "configs")
EXTENSION = ".conf"

TRUE_VALUES = ("1", "true", "yes", "on")
FALSE_VALUES = ("0", "false", "no", "off")


def _flag(text):
    value = text.strip().lower()
    if value in TRUE_VALUES:
        return True
    if value in FALSE_VALUES:
        return False
    raise ValueError("expected 1 or 0")


def _choice(*options):
    def parse(text):
        value = text.strip().lower()
        if value not in options:
            raise ValueError("expected one of: %s" % ", ".join(options))
        return value
    return parse


def _joint(text):
    value = text.strip()
    if value not in JOINTS:
        raise ValueError("expected a joint name like RKneePitch")
    return value


def _number(low, high=None):
    def parse(text):
        value = float(text)
        # float() accepts nan and inf, both break the simulation
        if value != value or value in (float("inf"), float("-inf")) or value < low or (high is not None and value > high):
            raise ValueError("expected a number from %g%s" % (low, " to %g" % high if high is not None else ""))
        return value
    return parse


# new setting is one line here, script flags, config files and validation built from it
SETTINGS = (
    ("NAO_FAKE_BATTERY", "battery_percent", 80.0, _number(0, 100), "battery at start, %"),
    ("NAO_FAKE_CHARGING", "charging", False, _flag, "1 charges about 1 % per minute, 0 drains about 0.5 % per minute"),
    ("NAO_FAKE_OVERHEAT", "overheat", "occasional", _choice("occasional", "constant", "off"),
     "occasional heats the joint for about 20 s every 3 minutes, constant keeps it hot, off never"),
    ("NAO_FAKE_OVERHEAT_JOINT", "overheat_joint", "RKneePitch", _joint, "joint that overheats"),
    ("NAO_FAKE_TIME_SCALE", "time_scale", 1.0, _number(0), "multiplies motion and speech time, 0 makes them instant"),
    ("NAO_FAKE_FAIL_RATE", "fail_rate", 0.0, _number(0, 1), "share of motion and speech commands that fail, 0 to 1"),
    ("NAO_FAKE_VIRTUAL", "virtual", False, _flag, "1 behaves like Choregraphe's virtual robot: only temperature status"),
    ("NAO_FAKE_UNREACHABLE", "unreachable", False, _flag, "1 makes NAOqi not answer at all"),
)
FLAGS = [setting[0] for setting in SETTINGS]
# switch and config file name, not settings themselves
OTHER_VARIABLES = ("NAO_FAKE", "NAO_FAKE_CONFIG")


class Config(object):
    def __init__(self, **values):
        for _, field, default, _, _ in SETTINGS:
            setattr(self, field, values.pop(field, default))
        if values:
            raise ValueError("unknown simulator settings: %s" % ", ".join(sorted(values)))

    def describe(self):
        parts = ["battery %d %%%s" % (self.battery_percent, " charging" if self.charging else "")]
        if self.overheat != "off":
            parts.append("%s overheats %s" % (self.overheat_joint, self.overheat))
        if self.time_scale != 1:
            parts.append("time scale %g" % self.time_scale)
        if self.fail_rate:
            parts.append("%d %% of commands fail" % round(self.fail_rate * 100))
        if self.virtual:
            parts.append("virtual robot")
        if self.unreachable:
            parts.append("unreachable")
        return ", ".join(parts)


def available_configs():
    return sorted(name[:-len(EXTENSION)] for name in os.listdir(CONFIG_DIR) if name.endswith(EXTENSION))


# ready config name or file path
def config_path(name):
    if os.path.isfile(name):
        return name
    path = os.path.join(CONFIG_DIR, name + EXTENSION)
    if os.path.isfile(path):
        return path
    raise ValueError("config %s is neither a file nor one of: %s" % (name, ", ".join(available_configs())))


def read_file(path):
    values = {}
    # explicit encoding, own config may have non-ascii comments and host locale may not be utf-8
    with io.open(path, encoding="utf-8") as source:
        for number, line in enumerate(source, 1):
            # no value contains #, rest of line is comment
            line = line.split("#", 1)[0].strip()
            if not line:
                continue
            key, separator, value = line.partition("=")
            key = key.strip()
            if not separator or key not in FLAGS:
                raise ValueError("%s line %d: expected one of %s=value" % (path, number, ", ".join(FLAGS)))
            values[key] = value.strip().strip("'\"")
    return values


def load(environ=None):
    environ = os.environ if environ is None else environ
    # typo in .env would be ignored silently otherwise
    unknown = sorted(key for key in environ if key.startswith("NAO_FAKE") and key not in FLAGS and key not in OTHER_VARIABLES)
    if unknown:
        raise ValueError("%s is unknown, settings are: %s" % (", ".join(unknown), ", ".join(FLAGS)))
    texts = {}
    name = environ.get("NAO_FAKE_CONFIG", "").strip()
    if name:
        texts.update(read_file(config_path(name)))
    texts.update((flag, environ[flag]) for flag in FLAGS if environ.get(flag, "").strip())
    values = {}
    for flag, field, _, parse, _ in SETTINGS:
        if flag not in texts:
            continue
        try:
            values[field] = parse(texts[flag])
        except ValueError as error:
            raise ValueError("%s=%s is invalid: %s" % (flag, texts[flag], error))
    return Config(**values)
