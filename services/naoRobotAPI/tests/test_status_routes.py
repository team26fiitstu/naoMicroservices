"""Offline tests for the read-only robot status endpoint of naoRobotAPI."""
import sys
import types
from unittest.mock import patch

from flask import Flask

from tests._support import OfflineCase, ROOT

# NAOqi is unavailable offline; the robot package imports it at module level.
naoqi_stub = sys.modules.setdefault("naoqi", types.ModuleType("naoqi"))
if not hasattr(naoqi_stub, "ALProxy"):
    naoqi_stub.ALProxy = lambda *args: (_ for _ in ()).throw(AssertionError("real NAOqi proxy requested"))
ROBOT_DIR = ROOT / "services/naoRobotAPI"
if str(ROBOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROBOT_DIR))

from robot.status import status, status_api  # noqa: E402

BATTERY_CHARGE = "Device/SubDeviceList/Battery/Charge/Sensor/Value"
BATTERY_CURRENT = "Device/SubDeviceList/Battery/Current/Sensor/Value"
CHARGING_FLAG = "BatteryChargingFlagChanged"


class FakeRobot(object):
    """Proxy factory of a robot with configurable modules; records every call."""

    def __init__(self, missing=(), memory=None, battery_fails=False):
        self.missing = set(missing)
        self.memory = {BATTERY_CHARGE: 0.5, CHARGING_FLAG: True} if memory is None else memory
        self.battery_fails = battery_fails
        self.calls = []

    def __call__(self, name, ip, port):
        self.calls.append(("proxy", name, ip, port))
        if name in self.missing:
            raise RuntimeError("module %s not found" % name)
        return FakeProxy(self, name)


class FakeProxy(object):
    def __init__(self, robot, name):
        self.robot = robot
        self.name = name

    def _call(self, method, value):
        self.robot.calls.append((self.name, method))
        return value

    def robotName(self):
        return self._call("robotName", "Nao")

    def systemVersion(self):
        return self._call("systemVersion", "2.8.7.7")

    def getBatteryCharge(self):
        if self.robot.battery_fails:
            raise RuntimeError("ALBattery failed")
        return self._call("getBatteryCharge", 78)

    def getOutputVolume(self):
        return self._call("getOutputVolume", 60)

    def getData(self, key):
        self.robot.calls.append((self.name, "getData", key))
        if key not in self.robot.memory:
            raise RuntimeError("key not found: %s" % key)
        return self.robot.memory[key]


class RobotStatusTests(OfflineCase):
    def setUp(self):
        super().setUp()
        env = patch.dict("os.environ", {"NAO_IP": "10.62.44.100", "NAO_PORT": "9561"})
        env.start()
        self.addCleanup(env.stop)
        app = Flask(__name__)
        app.register_blueprint(status_api.status_api, url_prefix="/robot")
        self.client = app.test_client()

    def get_status(self, robot):
        with patch.object(status, "ALProxy", robot):
            result = self.client.get("/robot/status")
        self.assertEqual(result.status_code, 200)
        return result.get_json()

    def test_connected_robot(self):
        robot = FakeRobot()
        self.assertEqual(self.get_status(robot), {
            "connected": True,
            "address": {"ip": "10.62.44.100", "port": 9561},
            "error": None,
            "name": "Nao",
            "naoqi_version": "2.8.7.7",
            "battery": {"charge_percent": 78, "charging": True},
            "volume_percent": 60,
        })
        self.assertTrue(all(call[2:] == ("10.62.44.100", 9561) for call in robot.calls if call[0] == "proxy"))

    def test_only_reads_the_robot(self):
        robot = FakeRobot()
        self.get_status(robot)
        methods = {call[1] for call in robot.calls if call[0] != "proxy"}
        self.assertEqual(methods, {"robotName", "systemVersion", "getBatteryCharge", "getOutputVolume", "getData"})

    def test_unreachable_robot(self):
        def unreachable(name, ip, port):
            raise RuntimeError("\tALBroker::createBroker\n\tCannot connect to tcp://10.62.44.100:9561")

        data = self.get_status(unreachable)
        self.assertFalse(data["connected"])
        self.assertIn("Cannot connect", data["error"])
        self.assertEqual(data["address"], {"ip": "10.62.44.100", "port": 9561})
        self.assertIsNone(data["name"])
        self.assertEqual(data["battery"], {"charge_percent": None, "charging": None})

    def test_virtual_robot_without_modules(self):
        robot = FakeRobot(missing=("ALSystem", "ALBattery", "ALAudioDevice"), memory={})
        data = self.get_status(robot)
        self.assertTrue(data["connected"])
        self.assertIsNone(data["name"])
        self.assertIsNone(data["naoqi_version"])
        self.assertEqual(data["battery"], {"charge_percent": None, "charging": None})
        self.assertIsNone(data["volume_percent"])

    def test_battery_falls_back_to_memory(self):
        robot = FakeRobot(battery_fails=True, memory={BATTERY_CHARGE: 0.314, CHARGING_FLAG: False})
        data = self.get_status(robot)
        self.assertEqual(data["battery"], {"charge_percent": 31, "charging": False})

    def test_power_plugged_event_is_read_too(self):
        robot = FakeRobot(memory={"BatteryPowerPluggedChanged": 1})
        self.assertTrue(self.get_status(robot)["battery"]["charging"])

    def test_battery_current_is_not_used_for_charging(self):
        robot = FakeRobot(memory={BATTERY_CURRENT: 0.8})
        self.assertIsNone(self.get_status(robot)["battery"]["charging"])

    def test_invalid_values_are_null(self):
        robot = FakeRobot(memory={CHARGING_FLAG: "yes"})
        with patch.object(FakeProxy, "getOutputVolume", lambda self: "loud"), \
                patch.object(FakeProxy, "robotName", lambda self: ""):
            data = self.get_status(robot)
        self.assertIsNone(data["volume_percent"])
        self.assertIsNone(data["name"])
        self.assertIsNone(data["battery"]["charging"])
