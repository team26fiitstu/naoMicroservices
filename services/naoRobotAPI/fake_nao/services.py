# only methods naoRobotAPI calls, new module is class with @service("ALName")
from __future__ import division

try:
    string_types = (basestring,)  # noqa: F821
except NameError:
    string_types = (str,)

from fake_nao.robot import JOINTS, NAME, NAOQI_VERSION, SECONDS_PER_WORD

SERVICES = {}


# virtual=False hides module on virtual robot, like Choregraphe
def service(name, virtual=True):
    def register(cls):
        cls.module_name = name
        cls.on_virtual_robot = virtual
        SERVICES[name] = cls
        return cls
    return register


class Service(object):
    module_name = None

    def __init__(self, robot):
        self.robot = robot

    # robot changes go here: logged, may fail, take their time
    def _command(self, method, detail, duration_s=0.0):
        self.robot.command(self.module_name, method, detail, duration_s)


# "Body", one name or list, like ALMotion; unknown joint fails like on robot
def _joints(names):
    if names == "Body":
        return list(JOINTS)
    joints = [names] if isinstance(names, string_types) else list(names)
    unknown = [joint for joint in joints if joint not in JOINTS]
    if unknown:
        raise RuntimeError("ALMotion: unknown joint %s" % ", ".join(unknown))
    return joints


def _each(values, count):
    return list(values) if isinstance(values, (list, tuple)) else [values] * count


# key frames per joint, robot ends at last one
def _last(value):
    return value[-1] if isinstance(value, (list, tuple)) else value


def _text(joints):
    return "%d joint%s" % (len(joints), "" if len(joints) == 1 else "s")


@service("ALMotion")
class ALMotion(Service):
    def getBodyNames(self, name):
        return _joints(name)

    def getAngles(self, names, use_sensors=True):
        return [self.robot.position(joint) for joint in _joints(names)]

    def getStiffnesses(self, names):
        return [self.robot.stiffness[joint] for joint in _joints(names)]

    def stiffnessInterpolation(self, names, stiffnesses, times):
        joints = _joints(names)
        values = [float(_last(value)) for value in _each(stiffnesses, len(joints))]
        # fails before changing, like angleInterpolation
        self._command("stiffnessInterpolation", _text(joints), max(_last(seconds) for seconds in _each(times, len(joints)) or [0]))
        self.robot.stiffness.update(zip(joints, values))

    def angleInterpolation(self, names, angles, times, is_absolute=True):
        joints = _joints(names)
        targets = {}
        for joint, angle in zip(joints, _each(angles, len(joints))):
            targets[joint] = float(_last(angle)) + (0.0 if is_absolute else self.robot.position(joint))
        duration = max(_last(seconds) for seconds in _each(times, len(joints)) or [0])
        # fails before moving, like robot rejecting command
        self._command("angleInterpolation", "%s in %g s" % (_text(joints), duration), duration)
        self.robot.move(targets)

    def goToPosture(self, posture, speed):
        self._command("goToPosture", posture, 2.0)


@service("ALTextToSpeech")
class ALTextToSpeech(Service):
    def say(self, text, language=None):
        if isinstance(text, bytes):
            text = text.decode("utf-8", "replace")
        if isinstance(language, bytes):
            language = language.decode("utf-8", "replace")
        self._command("say", u'"%s" (%s)' % (text, language or "English"), len(text.split()) * SECONDS_PER_WORD)

    def setParameter(self, name, value):
        pass


@service("ALMemory")
class ALMemory(Service):
    def getData(self, key):
        try:
            return self.robot.memory_value(key)
        except KeyError:
            raise RuntimeError("ALMemory::getData: Data %s not found" % key)

    def getListData(self, keys):
        result = []
        for key in keys:
            try:
                result.append(self.robot.memory_value(key))
            except KeyError:
                result.append(None)
        return result


@service("ALSystem")
class ALSystem(Service):
    def robotName(self):
        return NAME

    def systemVersion(self):
        return NAOQI_VERSION


@service("ALBattery", virtual=False)
class ALBattery(Service):
    def getBatteryCharge(self):
        return int(round(self.robot.battery_percent()))


@service("ALAudioDevice", virtual=False)
class ALAudioDevice(Service):
    def getOutputVolume(self):
        return self.robot.volume
