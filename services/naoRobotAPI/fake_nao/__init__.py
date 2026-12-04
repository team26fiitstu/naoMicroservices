# simulated robot behind same naoqi import, python 2.7 in container and 3 in tests
import os
import sys

from fake_nao.config import TRUE_VALUES

SHIM_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shim")


def enabled(environ=None):
    environ = os.environ if environ is None else environ
    return environ.get("NAO_FAKE", "").strip().lower() in TRUE_VALUES


def use_if_enabled(environ=None, path=None):
    path = sys.path if path is None else path
    if not enabled(environ):
        return False
    if SHIM_DIR not in path:
        path.insert(0, SHIM_DIR)
    # robot built at start, wrong NAO_FAKE_* value stops service right away
    from fake_nao.proxy import robot
    robot(environ)
    return True
