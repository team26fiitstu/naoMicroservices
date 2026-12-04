# simulated robot and real naoRobotAPI modules running on it
import os
import sys
import tempfile
import types
from unittest.mock import patch

from tests._support import OfflineCase, ROOT, load_module

# no NAOqi offline, robot package imports it at module level
naoqi_stub = sys.modules.setdefault("naoqi", types.ModuleType("naoqi"))
if not hasattr(naoqi_stub, "ALProxy"):
    naoqi_stub.ALProxy = lambda *args: (_ for _ in ()).throw(AssertionError("real NAOqi proxy requested"))
ROBOT_DIR = ROOT / "services/naoRobotAPI"
if str(ROBOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROBOT_DIR))

import fake_nao  # noqa: E402
from fake_nao import config, proxy  # noqa: E402
from fake_nao.robot import JOINTS, SimulatedFailure, SimulatedRobot  # noqa: E402
from robot.status import status  # noqa: E402
from robot.temperature import temperature  # noqa: E402

# own copy, route tests install their NAOqi stub before shared module is imported
setting_pose = load_module("fake_nao_setting_pose", ROBOT_DIR / "robot/setting_pose/setting_pose.py")

KNEE = "RKneePitch"
TEMPERATURE = "Device/SubDeviceList/%s/Temperature/Sensor/Value"
STATUS = "Device/SubDeviceList/%s/Temperature/Sensor/Status"
POSITION = "Device/SubDeviceList/%s/Position/Sensor/Value"


class Clock(object):
    def __init__(self):
        self.now = 1000.0
        self.slept = []

    def __call__(self):
        return self.now

    def sleep(self, seconds):
        self.slept.append(seconds)
        self.now += seconds


def flags(**settings):
    return dict(("NAO_FAKE_" + key.upper(), str(value)) for key, value in settings.items())


class FakeNaoCase(OfflineCase):
    def make_robot(self, environ=None, **settings):
        self.clock = Clock()
        self.lines = []
        robot = SimulatedRobot(config.load(dict(environ or {}, **flags(**settings))),
                               clock=self.clock, sleep=self.clock.sleep, out=self.lines.append)
        proxy.use_robot(robot)
        self.addCleanup(proxy.use_robot, None)
        return robot

    def module(self, name):
        return proxy.ALProxy(name, "127.0.0.1", 9559)


class Switch(FakeNaoCase):
    def test_without_nao_fake_import_path_stays_as_before(self):
        path = ["/pynaoqi"]
        self.assertFalse(fake_nao.use_if_enabled({}, path))
        self.assertFalse(fake_nao.use_if_enabled({"NAO_FAKE": "0"}, path))
        self.assertEqual(path, ["/pynaoqi"])

    def test_nao_fake_puts_simulated_naoqi_first(self):
        path = ["/pynaoqi"]
        self.addCleanup(proxy.use_robot, None)
        with patch("sys.stdout"):
            self.assertTrue(fake_nao.use_if_enabled({"NAO_FAKE": "true"}, path))
        self.assertEqual(path, [fake_nao.SHIM_DIR, "/pynaoqi"])
        shim = load_module("fake_naoqi_shim", ROBOT_DIR / "fake_nao/shim/naoqi.py")
        self.assertIs(shim.ALProxy, proxy.ALProxy)

    def test_wrong_setting_stops_start_with_its_name(self):
        with self.assertRaisesRegex(ValueError, "NAO_FAKE_OVERHEAT=lava is invalid"):
            fake_nao.use_if_enabled({"NAO_FAKE": "1", "NAO_FAKE_OVERHEAT": "lava"}, [])
        with self.assertRaisesRegex(ValueError, "NAO_FAKE_FAIL_RATE=2 is invalid"):
            config.load(flags(fail_rate=2))
        for broken in ("nan", "inf"):
            with self.assertRaisesRegex(ValueError, "NAO_FAKE_TIME_SCALE=%s is invalid" % broken):
                config.load(flags(time_scale=broken))
        with self.assertRaisesRegex(ValueError, "NAO_FAKE_OVERHEAT_JOINT=Knee is invalid: expected a joint name"):
            config.load(flags(overheat_joint="Knee"))
        with self.assertRaisesRegex(ValueError, "NAO_FAKE_BATERY is unknown"):
            config.load({"NAO_FAKE_BATERY": "20"})


class Settings(FakeNaoCase):
    def test_defaults_and_single_flags(self):
        default = config.load({})
        self.assertEqual((default.battery_percent, default.overheat, default.overheat_joint), (80.0, "occasional", KNEE))
        changed = config.load(flags(battery=20, overheat="constant", overheat_joint="LElbowRoll", virtual=1))
        self.assertEqual((changed.battery_percent, changed.overheat, changed.overheat_joint, changed.virtual),
                         (20.0, "constant", "LElbowRoll", True))
        self.assertEqual(config.load({"NAO_FAKE_BATTERY": ""}).battery_percent, 80.0)

    def test_config_file_then_flags_on_top(self):
        ready = config.load({"NAO_FAKE_CONFIG": "fast"})
        self.assertEqual((ready.time_scale, ready.overheat), (0.0, "off"))
        on_top = config.load(dict(flags(overheat="constant"), NAO_FAKE_CONFIG="fast"))
        self.assertEqual((on_top.time_scale, on_top.overheat), (0.0, "constant"))
        with tempfile.NamedTemporaryFile("w", suffix=".conf", delete=False) as file:
            file.write("# own config\nNAO_FAKE_BATTERY=33\n\nNAO_FAKE_CHARGING=1\n")
        self.addCleanup(os.unlink, file.name)
        own = config.load({"NAO_FAKE_CONFIG": file.name})
        self.assertEqual((own.battery_percent, own.charging), (33.0, True))

    def test_every_ready_config_is_complete_and_valid(self):
        for name in config.available_configs():
            with self.subTest(config=name):
                self.assertEqual(sorted(config.read_file(config.config_path(name))), sorted(config.FLAGS))
                config.load({"NAO_FAKE_CONFIG": name})

    def test_wrong_config_names_the_problem(self):
        with self.assertRaisesRegex(ValueError, "config lava is neither a file nor one of: .*overheat"):
            config.load({"NAO_FAKE_CONFIG": "lava"})
        with tempfile.NamedTemporaryFile("w", suffix=".conf", delete=False) as file:
            file.write("NAO_FAKE_BATERY=33\n")
        self.addCleanup(os.unlink, file.name)
        with self.assertRaisesRegex(ValueError, "line 1: expected one of NAO_FAKE_BATTERY"):
            config.load({"NAO_FAKE_CONFIG": file.name})


class Modules(FakeNaoCase):
    def test_unknown_module_and_unreachable_robot_fail_like_naoqi(self):
        self.make_robot()
        with self.assertRaisesRegex(RuntimeError, "Can't find service: ALLeds"):
            self.module("ALLeds")
        self.make_robot(unreachable=1)
        with self.assertRaisesRegex(RuntimeError, "unreachable"):
            self.module("ALMemory")

    def test_virtual_robot_reports_only_temperature_status(self):
        self.make_robot(virtual=1)
        self.assertEqual(self.module("ALMemory").getListData([TEMPERATURE % KNEE, STATUS % KNEE]), [None, 0.0])
        with self.assertRaisesRegex(RuntimeError, "ALBattery"):
            self.module("ALBattery")

    def test_motion_moves_joints_takes_scaled_time_and_is_logged(self):
        self.make_robot(time_scale=0.5)
        motion = self.module("ALMotion")
        self.assertEqual(motion.getBodyNames("Body"), list(JOINTS))
        motion.angleInterpolation(["HeadYaw", "LElbowRoll"], [0.5, 0.2], [2.0, 2.0], True)
        self.assertEqual(self.clock.slept, [1.0])
        self.assertEqual(self.module("ALMemory").getData(POSITION % "HeadYaw"), 0.5)
        self.assertEqual(motion.getAngles("LElbowRoll", True), [0.2])
        self.assertIn("ALMotion.angleInterpolation 2 joints in 2 s", self.lines[-1])

    def test_key_frames_end_at_last_one_and_unknown_joint_fails(self):
        self.make_robot(time_scale=0)
        motion = self.module("ALMotion")
        motion.angleInterpolation(["HeadYaw"], [[0.1, 0.4]], [[1.0, 2.0]], True)
        self.assertEqual(motion.getAngles("HeadYaw", True), [0.4])
        with self.assertRaisesRegex(RuntimeError, "unknown joint LKnee"):
            motion.angleInterpolation(["LKnee"], [0.1], [1.0], True)

    def test_speech_is_logged_with_text_and_takes_time_per_word(self):
        self.make_robot()
        self.module("ALTextToSpeech").say(u"sadám a vstanem".encode("utf-8"), "Slovak")
        self.assertIn(u'"sadám a vstanem" (Slovak)', self.lines[-1])
        self.assertAlmostEqual(self.clock.slept[-1], 3 * 0.35)

    def test_fail_rate_fails_command_before_moving(self):
        self.make_robot(fail_rate=1)
        motion = self.module("ALMotion")
        with self.assertRaises(SimulatedFailure):
            motion.angleInterpolation("HeadYaw", 1.0, 1.0, True)
        self.assertEqual(motion.getAngles("HeadYaw", True), [0.0])
        with self.assertRaises(SimulatedFailure):
            motion.stiffnessInterpolation("Body", 1.0, 1.0)
        self.assertEqual(motion.getStiffnesses("HeadYaw"), [0.0])


class Sensors(FakeNaoCase):
    def warmer(self, joint, than):
        memory = self.module("ALMemory")
        return memory.getData(TEMPERATURE % joint) - memory.getData(TEMPERATURE % than)

    def test_moved_joint_warms_up_and_cools_down(self):
        self.make_robot(overheat="off", time_scale=0)
        before = self.warmer("LElbowRoll", "RElbowRoll")
        self.module("ALMotion").angleInterpolation("LElbowRoll", -1.5, 1.0, True)
        self.assertGreater(self.warmer("LElbowRoll", "RElbowRoll") - before, 4)
        self.assertGreater(self.module("ALMemory").getData("Device/SubDeviceList/LElbowRoll/ElectricCurrent/Sensor/Value"), 0.5)
        self.clock.now += 1200
        self.assertLess(abs(self.warmer("LElbowRoll", "RElbowRoll") - before), 0.5)

    def statuses(self, joint, seconds=360):
        memory = self.module("ALMemory")
        start = self.clock.now
        found = []
        for step in range(0, seconds, 5):
            self.clock.now = start + step
            found.append(memory.getData(STATUS % joint))
        return found

    def test_one_joint_occasionally_overheats(self):
        self.make_robot()
        knee = self.statuses(KNEE)
        self.assertGreater(max(knee), 0)
        self.assertEqual(min(knee), 0)
        self.assertEqual(max(self.statuses("LKneePitch")), 0)

    def test_constant_overheat_keeps_chosen_joint_hot(self):
        self.make_robot(overheat="constant", overheat_joint="LElbowRoll")
        self.assertGreater(min(self.statuses("LElbowRoll")), 0)
        self.assertEqual(max(self.statuses(KNEE)), 0)

    def test_overheat_reaches_warning_on_every_joint_whatever_its_normal_temperature(self):
        # arms run cooler than legs, a fixed extra would stay below the warning there
        for joint in JOINTS:
            with self.subTest(joint=joint):
                self.make_robot(overheat="constant", overheat_joint=joint)
                self.assertGreater(min(self.statuses(joint)), 0)
                self.make_robot(overheat_joint=joint)
                self.assertGreater(max(self.statuses(joint)), 0)

    def test_battery_drains_or_charges_over_time(self):
        self.make_robot(battery=50)
        self.clock.now += 600
        self.assertEqual(self.module("ALBattery").getBatteryCharge(), 45)
        self.make_robot(battery=40, charging=1)
        self.clock.now += 600
        self.assertEqual(self.module("ALBattery").getBatteryCharge(), 50)
        self.assertIs(self.module("ALMemory").getData("BatteryChargingFlagChanged"), True)


class RealModules(FakeNaoCase):

    def test_status_reads_everything_from_simulated_robot(self):
        self.make_robot(battery=25)
        result = status.read_status(proxy.ALProxy)
        self.assertTrue(result["connected"])
        self.assertEqual(result["name"], "Fake NAO")
        self.assertEqual(result["battery"], {"charge_percent": 25, "charging": False})
        self.assertEqual(result["volume_percent"], 60)
        self.make_robot(unreachable=1)
        self.assertFalse(status.read_status(proxy.ALProxy)["connected"])

    def test_temperature_sensors_read_every_joint(self):
        self.make_robot()
        joints = temperature.NaoSensors(proxy.ALProxy).read()
        self.assertEqual(sorted(joints), sorted(JOINTS))
        self.assertTrue(all(isinstance(values["temperature_c"], float) for values in joints.values()))

    def test_set_pose_moves_the_simulated_robot(self):
        self.make_robot(time_scale=0)
        with patch.object(setting_pose, "ALProxy", proxy.ALProxy):
            setting_pose.set_nao_pose([0.25] * 22)
        motion = self.module("ALMotion")
        self.assertEqual(motion.getAngles(["LShoulderPitch", "HeadPitch", "RAnkleRoll"], True), [0.25] * 3)
        self.assertEqual(motion.getStiffnesses("HeadYaw"), [1.0])
