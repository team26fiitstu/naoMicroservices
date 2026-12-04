import threading

from fake_nao import config as config_module
from fake_nao.robot import SimulatedRobot
from fake_nao.services import SERVICES

_robot = None
_robot_lock = threading.Lock()


# one robot per process
def robot(environ=None):
    global _robot
    with _robot_lock:
        if _robot is None:
            _robot = SimulatedRobot(config_module.load(environ))
        return _robot


# tests swap robot, None builds new one on next call
def use_robot(simulated):
    global _robot
    with _robot_lock:
        _robot = simulated


# same signature and errors as naoqi.ALProxy
def ALProxy(name, ip=None, port=None):
    current = robot()
    if current.config.unreachable:
        raise RuntimeError("ALProxy::ALProxy Can't find service: %s (simulated unreachable robot at tcp://%s:%s)" % (name, ip, port))
    cls = SERVICES.get(name)
    if cls is None or (current.config.virtual and not cls.on_virtual_robot):
        raise RuntimeError("ALProxy::ALProxy Can't find service: %s" % name)
    return cls(current)
