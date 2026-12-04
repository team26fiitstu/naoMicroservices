# command line start of simulated robot
import io
import tempfile
import unittest
from pathlib import Path
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch

from scripts import fake_nao


def run(*argv):
    out, err = io.StringIO(), io.StringIO()
    with redirect_stdout(out), redirect_stderr(err):
        code = fake_nao.main(list(argv))
    return code, out.getvalue(), err.getvalue()


class FakeNaoScript(unittest.TestCase):
    def setUp(self):
        # own .env per test, real one of the developer must not matter
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.env_file = Path(directory.name) / ".env"
        patcher = patch.object(fake_nao, "ENV_FILE", self.env_file)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_every_setting_has_a_flag(self):
        help_text = fake_nao.build_parser().format_help()
        for flag in fake_nao.config.FLAGS:
            self.assertIn(fake_nao.option(flag), help_text)

    def test_config_file_then_flags_go_to_the_robot_service(self):
        code, out, _ = run("--config", "fast", "--battery", "20", "--dry-run")
        self.assertEqual(code, 0)
        self.assertIn('NAO_FAKE: "1"', out)
        self.assertIn('NAO_FAKE_BATTERY: "20"', out)
        self.assertIn('NAO_FAKE_TIME_SCALE: "0"', out)
        self.assertIn("Simulated NAO: battery 20 %", out)

    def test_settings_from_env_file_are_shown_and_flags_win(self):
        self.env_file.write_text('LLM_MODEL=x\n# NAO_FAKE_BATTERY=99\nNAO_FAKE_BATTERY="20"  \nNAO_FAKE_CHARGING=1 # charger\n')
        _, out, _ = run("--dry-run")
        self.assertIn("Simulated NAO: battery 20 % charging", out)
        _, out, _ = run("--battery", "60", "--dry-run")
        self.assertIn("Simulated NAO: battery 60 % charging", out)

    def test_env_file_values_are_read_like_compose(self):
        self.env_file.write_text(
            'NAO_FAKE_BATTERY="20" # battery at start\n'
            "NAO_FAKE_OVERHEAT='constant'\t# always hot\n"
            "NAO_FAKE_OVERHEAT_JOINT=LElbowRoll\n"
            'NAO_FAKE_TIME_SCALE="0"\n'
            "export NAO_FAKE_FAIL_RATE=0.5 # half fails\n"
        )
        self.assertEqual(fake_nao.env_file_values(self.env_file), {
            "NAO_FAKE_BATTERY": "20",
            "NAO_FAKE_OVERHEAT": "constant",
            "NAO_FAKE_OVERHEAT_JOINT": "LElbowRoll",
            "NAO_FAKE_TIME_SCALE": "0",
            "NAO_FAKE_FAIL_RATE": "0.5",
        })
        code, out, _ = run("--dry-run")
        self.assertEqual(code, 0)
        self.assertIn("Simulated NAO: battery 20 %", out)

    def test_typo_in_env_file_is_reported_before_anything_starts(self):
        self.env_file.write_text("NAO_FAKE_BATERY=20\n")
        with patch.object(fake_nao.subprocess, "run") as compose:
            code, _, err = run()
        self.assertEqual(code, 2)
        self.assertIn("NAO_FAKE_BATERY is unknown", err)
        compose.assert_not_called()

    def test_wrong_value_is_reported_before_anything_starts(self):
        with patch.object(fake_nao.subprocess, "run") as compose:
            code, _, err = run("--overheat", "lava")
        self.assertEqual(code, 2)
        self.assertIn("NAO_FAKE_OVERHEAT=lava is invalid", err)
        compose.assert_not_called()

    def test_starts_compose_with_temporary_settings_file(self):
        with patch.object(fake_nao.subprocess, "run") as compose:
            compose.return_value.returncode = 0
            code, out, _ = run("--fail-rate", "0.3", "--no-build")
        self.assertEqual(code, 0)
        command = compose.call_args.args[0]
        self.assertEqual(command[:4], ["docker", "compose", "-f", "docker-compose.dev.yml"])
        self.assertTrue(command[5].endswith(".yml"))
        self.assertEqual(command[6:], ["up", "-d"])
        self.assertIn("make dev-logs-nao-robot-api", out)


if __name__ == "__main__":
    unittest.main()
