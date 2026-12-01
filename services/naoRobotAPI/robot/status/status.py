# -*- coding: utf-8 -*-
"""Read-only robot status: connection, name, NAOqi version, battery and volume.

Only reads values; never sends motion, stiffness or audio commands. Runs on
Python 2.7 in the NAOqi container and on Python 3 in the offline test suite.
Every value is read separately and is None when the robot does not provide it,
for example on Choregraphe's virtual robot, which lacks some modules.
"""
from __future__ import division

import numbers

from naoqi import ALProxy

from robot.temperature.temperature import nao_address

BATTERY_CHARGE_KEY = "Device/SubDeviceList/Battery/Charge/Sensor/Value"
# Battery current in amperes, positive while the battery is charging.
BATTERY_CURRENT_KEY = "Device/SubDeviceList/Battery/Current/Sensor/Value"
# Small positive currents are measurement noise, not charging.
CHARGING_MIN_CURRENT_A = 0.05


def _number(value):
    if isinstance(value, bool) or not isinstance(value, numbers.Real):
        return None
    value = float(value)
    return None if value != value else value  # NaN -> None


def _text(value):
    if value is None:
        return None
    value = value if isinstance(value, type(u"")) else str(value)
    return value or None


def _try(read):
    try:
        return read()
    except Exception:
        return None


def _percent(value):
    value = _number(value)
    if value is None:
        return None
    return int(round(max(0.0, min(100.0, value))))


def _battery(proxy, memory):
    charge = _try(lambda: proxy("ALBattery").getBatteryCharge())
    if _number(charge) is None:
        # ALMemory reports the charge as a fraction from 0 to 1.
        fraction = _number(_try(lambda: memory.getData(BATTERY_CHARGE_KEY)))
        charge = fraction * 100 if fraction is not None else None
    current = _number(_try(lambda: memory.getData(BATTERY_CURRENT_KEY)))
    return {
        "charge_percent": _percent(charge),
        "charging": None if current is None else current > CHARGING_MIN_CURRENT_A,
    }


def read_status(proxy_factory=None):
    """Return the robot status; connected is False when NAOqi is unreachable."""
    proxy_factory = proxy_factory or ALProxy
    ip, port = nao_address()
    status = {
        "connected": False,
        "address": {"ip": ip, "port": port},
        "error": None,
        "name": None,
        "naoqi_version": None,
        "battery": {"charge_percent": None, "charging": None},
        "volume_percent": None,
    }
    try:
        memory = proxy_factory("ALMemory", ip, port)
    except Exception as error:
        status["error"] = str(error).strip() or error.__class__.__name__
        return status

    def proxy(name):
        return proxy_factory(name, ip, port)

    status["connected"] = True
    system = _try(lambda: proxy("ALSystem"))
    if system is not None:
        status["name"] = _text(_try(lambda: system.robotName()))
        status["naoqi_version"] = _text(_try(lambda: system.systemVersion()))
    status["battery"] = _battery(proxy, memory)
    status["volume_percent"] = _percent(_try(lambda: proxy("ALAudioDevice").getOutputVolume()))
    return status
