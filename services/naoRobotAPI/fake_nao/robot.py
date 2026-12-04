# values computed from time since start, smooth without background thread
from __future__ import division

import math
import random
import sys
import threading
import time
import zlib

# ALMotion.getBodyNames("Body") of NAO V6
JOINTS = (
    "HeadYaw", "HeadPitch",
    "LShoulderPitch", "LShoulderRoll", "LElbowYaw", "LElbowRoll", "LWristYaw", "LHand",
    "LHipYawPitch", "LHipRoll", "LHipPitch", "LKneePitch", "LAnklePitch", "LAnkleRoll",
    "RHipYawPitch", "RHipRoll", "RHipPitch", "RKneePitch", "RAnklePitch", "RAnkleRoll",
    "RShoulderPitch", "RShoulderRoll", "RElbowYaw", "RElbowRoll", "RWristYaw", "RHand",
)

# legs carry body, run warmer
AMBIENT_C = 32.0
JOINT_SPREAD_C = 6.0
LEG_PARTS = ("Hip", "Knee", "Ankle")
LEG_EXTRA_C = 8.0
WAVE_C = 1.5
WAVE_S = 40.0
HEAT_PER_RAD_C = 3.0
HEAT_DECAY_S = 120.0
HEAT_MAX_C = 25.0
# overheated joint reaches this whatever its normal temperature, between status 1 and 2
OVERHEAT_PEAK_C = 76.0
OVERHEAT_PERIOD_S = 180.0
# NAO status 1 when joint gets hot, 2 when it limits stiffness
STATUS_LEVELS_C = ((78.0, 2), (70.0, 1))

CURRENT_PER_RAD_A = 0.4
CURRENT_DECAY_S = 3.0

SECONDS_PER_WORD = 0.35

# percent per minute
BATTERY_DRAIN = 0.5
BATTERY_CHARGE = 1.0

NAME = "Fake NAO"
NAOQI_VERSION = "2.8.6.23"
VOLUME_PERCENT = 60

PREFIX = "[fake-nao]"


class SimulatedFailure(RuntimeError):
    pass


# container output buffered, without flush command lines show up late
def print_now(line):
    sys.stdout.write(line + "\n")
    sys.stdout.flush()


# same 0..1 value per joint on every start, joints differ but do not jump
def _stable_fraction(name):
    return (zlib.crc32(name.encode("utf-8")) & 0xffff) / 0xffff


class SimulatedRobot(object):
    def __init__(self, config, clock=time.time, sleep=time.sleep, rng=None, out=print_now):
        self.config = config
        self.clock = clock
        self._sleep = sleep
        self.rng = rng or random.Random()
        self.out = out
        self.started = clock()
        self.lock = threading.Lock()
        self.angles = dict((joint, 0.0) for joint in JOINTS)
        self.stiffness = dict((joint, 0.0) for joint in JOINTS)
        # per joint: time of last motion, heat and current at that time
        self.heat = dict((joint, (self.started, 0.0, 0.0)) for joint in JOINTS)
        self.volume = VOLUME_PERCENT
        self.log("simulated robot ready: %s" % config.describe())

    def log(self, message):
        line = u"%s %s" % (PREFIX, message)
        # python 2 in container prints unicode as ascii, so bytes
        self.out(line if isinstance(line, str) else line.encode("utf-8"))

    def command(self, service, method, detail, duration_s=0.0):
        failed = self.config.fail_rate and self.rng.random() < self.config.fail_rate
        self.log("%s.%s %s%s" % (service, method, detail, " -> simulated failure" if failed else ""))
        if failed:
            raise SimulatedFailure("simulated failure of %s.%s" % (service, method))
        wait = duration_s * self.config.time_scale
        if wait > 0:
            self._sleep(wait)

    # moved joints warm up by distance
    def move(self, targets):
        now = self.clock()
        with self.lock:
            for joint, angle in targets.items():
                distance = abs(angle - self.angles[joint])
                heat, current = self._heat_now(joint, now)
                self.heat[joint] = (now, min(HEAT_MAX_C, heat + distance * HEAT_PER_RAD_C), current + distance * CURRENT_PER_RAD_A)
                self.angles[joint] = angle

    def _heat_now(self, joint, now):
        since, heat, current = self.heat[joint]
        elapsed = max(0.0, now - since)
        return heat * math.exp(-elapsed / HEAT_DECAY_S), current * math.exp(-elapsed / CURRENT_DECAY_S)

    def temperature(self, joint, now=None):
        now = self.clock() if now is None else now
        fraction = _stable_fraction(joint)
        base = AMBIENT_C + fraction * JOINT_SPREAD_C
        if any(part in joint for part in LEG_PARTS):
            base += LEG_EXTRA_C
        # slow wave, values alive even without motion
        wave = WAVE_C * math.sin((now - self.started) / WAVE_S + fraction * 2 * math.pi)
        with self.lock:
            heat = self._heat_now(joint, now)[0]
        normal = base + heat
        return normal + wave + self._overheat(joint, now) * max(0.0, OVERHEAT_PEAK_C - normal)

    # share of the way to OVERHEAT_PEAK_C, 0 to 1
    def _overheat(self, joint, now):
        config = self.config
        if config.overheat == "off" or joint != config.overheat_joint:
            return 0.0
        if config.overheat == "constant":
            return 1.0
        # hot within first quarter of period, first time a third of period after start
        phase = ((now - self.started) / OVERHEAT_PERIOD_S - 1.0 / 3) % 1.0
        return math.sin(phase * 4 * math.pi) if phase < 0.25 else 0.0

    def temperature_status(self, joint, now=None):
        temperature = self.temperature(joint, now)
        for threshold, level in STATUS_LEVELS_C:
            if temperature >= threshold:
                return level
        return 0

    def current(self, joint, now=None):
        now = self.clock() if now is None else now
        with self.lock:
            return self._heat_now(joint, now)[1]

    def battery_percent(self, now=None):
        now = self.clock() if now is None else now
        minutes = (now - self.started) / 60.0
        change = BATTERY_CHARGE if self.config.charging else -BATTERY_DRAIN
        return max(0.0, min(100.0, self.config.battery_percent + change * minutes))

    def position(self, joint):
        with self.lock:
            return self.angles[joint]

    # KeyError when robot has no such key, like ALMemory
    def memory_value(self, key):
        if key in ROBOT_KEYS:
            if self.config.virtual:
                raise KeyError(key)
            return ROBOT_KEYS[key](self)
        prefix, _, rest = key.partition("Device/SubDeviceList/")
        joint, _, sensor = rest.partition("/")
        if prefix or joint not in self.angles or sensor not in JOINT_SENSORS:
            raise KeyError(key)
        # Choregraphe virtual robot has joint keys but reports only temperature status
        if self.config.virtual and sensor not in VIRTUAL_JOINT_SENSORS:
            return None
        return JOINT_SENSORS[sensor](self, joint)


# new ALMemory key is one line here
ROBOT_KEYS = {
    "Device/SubDeviceList/Battery/Charge/Sensor/Value": lambda robot: robot.battery_percent() / 100.0,
    "BatteryChargingFlagChanged": lambda robot: robot.config.charging,
    "BatteryPowerPluggedChanged": lambda robot: robot.config.charging,
}

# sensors under Device/SubDeviceList/<Joint>/, new one is one line here
JOINT_SENSORS = {
    "Temperature/Sensor/Value": lambda robot, joint: round(robot.temperature(joint), 1),
    "Temperature/Sensor/Status": lambda robot, joint: float(robot.temperature_status(joint)),
    "Position/Sensor/Value": lambda robot, joint: robot.position(joint),
    "ElectricCurrent/Sensor/Value": lambda robot, joint: round(robot.current(joint), 3),
}
VIRTUAL_JOINT_SENSORS = ("Temperature/Sensor/Status",)
