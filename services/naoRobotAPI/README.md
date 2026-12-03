# NAO Robot API

Flask API for sending pose and speech commands to a SoftBank NAO robot using the bundled NAOqi SDK.

## Run

From the repository root, set the robot address and start the service:

```sh
NAO_IP=127.0.0.1 NAO_PORT=9559 docker compose -f docker-compose.dev.yml up --build naorobotapi
```

Replace `127.0.0.1` with the reachable IP address of your NAO robot to use robot commands.

The API listens on `http://localhost:5000`. The container uses Python 2.7 and the bundled NAOqi libraries for `linux/amd64`.

## Endpoints

- `GET /` — health check; returns `OK`. It does not contact the robot.
- `GET /robot/status` — read-only robot status, always `200`; see below.
- `GET /tests/test` — run the robot movement demo.
- `POST /setting_pose/setPose` — set 22 joint angles: `{"angles": [/* 22 numbers */]}`.
- `POST /setting_pose/setPoseMediapipe` — send pose data in the request body.
- `POST /voiceLines/applyVoiceLine` — apply speech settings or speak text. Example: `{"voice_lines": {"lang": "English", "extractedText": "Hello"}}`.
- `POST /control/reservation` — reserve or renew robot control with `{"token":"<run_id>"}`.
- `DELETE /control/reservation` — release that reservation with the same JSON body.
- `GET /temperature` — read-only snapshot of all joints; see below.
- `POST /temperature/log/start`, `POST /temperature/log/stop` — start and stop background temperature logging.
- `GET /temperature/log/active`, `GET /temperature/log`, `GET /temperature/log/<log_id>`, `GET /temperature/log/<log_id>/summary` — the running log, recorded logs, a log as CSV, and its summary.
- `DELETE /temperature/log/<log_id>` — delete a recorded log (CSV and summary); `409` for the running log.

Reservation tokens must be non-empty strings of at most 64 characters.

Robot-changing requests are serialized within this service process. While a
choreography has a reservation, pose, speech and test commands must include
`X-Robot-Run-Token: <run_id>`; other requests receive `409`. Translator renews
the reservation while its run is active and releases it after stopping. If
translator disappears, the reservation expires after 120 seconds. This token
coordinates commands; it is not an authentication credential. Run one robot
API process per robot, since locks and reservations are kept in process memory.
If translator cannot confirm a release, it rejects new playback with `409`
until the possible reservation has expired (up to 120 seconds).
Release also retires the token, so a delayed renewal cannot reserve the robot
again. The service remembers the most recent 1000 retired tokens in memory;
`DELETE` is safe to repeat even if the lease has expired.

Pose and speech commands need a reachable robot at `NAO_IP:NAO_PORT`. `setPoseMediapipe` currently forwards the raw request body to its handler;

## Joint temperatures

`GET /temperature` only reads values from `ALMemory`; it never moves the robot and does not wait for robot commands in progress. Every value is `null` when the robot does not provide it (Choregraphe's virtual robot reports only `status`). When NAOqi is unreachable, it returns `503`.

```json
{
  "timestamp": "2026-11-25T14:02:11.123Z",
  "joints": {
    "HeadYaw": {"temperature_c": 34.0, "status": 0.0, "position_rad": 0.01, "current_a": 0.02},
    "RShoulderPitch": {"temperature_c": 61.0, "status": 1.0, "position_rad": 1.4, "current_a": 0.3}
  }
}
```

| Field | Source |
| --- | --- |
| joint names | `ALMotion.getBodyNames("Body")`, including `LHand` and `RHand` |
| `temperature_c` | `Device/SubDeviceList/<Joint>/Temperature/Sensor/Value` |
| `status` | `Device/SubDeviceList/<Joint>/Temperature/Sensor/Status`; greater than 0 means NAO reports the joint as hot |
| `position_rad` | `Device/SubDeviceList/<Joint>/Position/Sensor/Value` |
| `current_a` | `Device/SubDeviceList/<Joint>/ElectricCurrent/Sensor/Value` |

The web server (nginx in Docker and Kubernetes, and the Vite dev proxy) forwards `/temperature` and `/temperature/*` to this service. The log endpoints, their request body, the CSV and summary files are described in [docs/joint-temperature-logging.md](../../docs/joint-temperature-logging.md).

## Robot status

`GET /robot/status` only reads values; it never moves the robot and does not wait for robot commands in progress. Every value is read separately and is `null` when the robot does not provide it (Choregraphe's virtual robot lacks some modules). When NAOqi is unreachable, `connected` is `false` and `error` contains the reason.

```json
{
  "connected": true,
  "address": {"ip": "10.62.44.100", "port": 9561},
  "error": null,
  "name": "Nao",
  "naoqi_version": "2.8.7.7",
  "battery": {"charge_percent": 78, "charging": false},
  "volume_percent": 60
}
```

| Field | Source |
| --- | --- |
| `address` | `NAO_IP` and `NAO_PORT` this service connects to |
| `name`, `naoqi_version` | `ALSystem.robotName()`, `ALSystem.systemVersion()` |
| `battery.charge_percent` | `ALBattery.getBatteryCharge()`, or `Device/SubDeviceList/Battery/Charge/Sensor/Value` in `ALMemory` |
| `battery.charging` | last value of the `ALBattery` event `BatteryChargingFlagChanged` (also named `BatteryPowerPluggedChanged`) in `ALMemory`; `true` while the battery is connected to a power source |
| `volume_percent` | `ALAudioDevice.getOutputVolume()` |

The address is the configured one, not an address reported by the robot: in the lab the robot is reached through a forwarded port (for example `9561`), which the robot itself does not know.

The web server (nginx in Docker and Kubernetes, and the Vite dev proxy) forwards the exact path `/robot/status` to this service. The Robot page of the web app polls it every 5 s and marks a battery below 30 % (`MIN_BATTERY_PERCENT` in `web/src/lib/robot.ts`), the limit of the *Robot Lab Safety and Test Record Handbook*.

## Simulated robot

For manual testing without a robot or Choregraphe. With `NAO_FAKE=1`, `import naoqi` resolves to `fake_nao/shim/naoqi.py` instead of the bundled SDK, so all routes, the command lock, reservations and temperature logging run unchanged and only the robot behind `ALProxy` is simulated. Without `NAO_FAKE` nothing changes.

Start the whole stack with it from the repository root, settings are flags:

```sh
python3 scripts/fake_nao.py                                  # defaults
python3 scripts/fake_nao.py --battery 20 --overheat constant
python3 scripts/fake_nao.py --config fast --fail-rate 0.3    # ready config, one flag changed
python3 scripts/fake_nao.py --config my-robot.conf          # own config file
python3 scripts/fake_nao.py --help                           # all flags
make dev-fake ARGS="--battery 20"                            # the same through make
```

Without the script, set `NAO_FAKE=1` and any `NAO_FAKE_*` value in the root `.env` and recreate `naorobotapi`. A wrong value stops the start with a message naming it.

Every robot command is printed to the service log (`make dev-logs-nao-robot-api`):

```
[fake-nao] simulated robot ready: battery 80 %, RKneePitch overheats occasional
[fake-nao] ALMotion.angleInterpolation 22 joints in 3 s
[fake-nao] ALTextToSpeech.say "sadám" (Slovak)
```

### Settings

Each setting is a flag of the script and a `NAO_FAKE_*` variable:

| Flag | Variable | Meaning | Default |
| --- | --- | --- | --- |
| `--battery` | `NAO_FAKE_BATTERY` | battery at start, % | `80` |
| `--charging` | `NAO_FAKE_CHARGING` | `1` charges about 1 % per minute, `0` drains about 0.5 % per minute | `0` |
| `--overheat` | `NAO_FAKE_OVERHEAT` | `occasional` heats the joint for about 20 s every 3 minutes, `constant` keeps it hot, `off` never | `occasional` |
| `--overheat-joint` | `NAO_FAKE_OVERHEAT_JOINT` | joint that overheats | `RKneePitch` |
| `--time-scale` | `NAO_FAKE_TIME_SCALE` | multiplies motion and speech time, `0` makes them instant | `1` |
| `--fail-rate` | `NAO_FAKE_FAIL_RATE` | share of motion and speech commands that fail, 0 to 1 | `0` |
| `--virtual` | `NAO_FAKE_VIRTUAL` | `1` behaves like Choregraphe's virtual robot: only temperature status, no battery and volume | `0` |
| `--unreachable` | `NAO_FAKE_UNREACHABLE` | `1` makes NAOqi not answer at all | `0` |

A config file has the same `NAO_FAKE_*=value` lines. Ready ones in `fake_nao/configs/` cover cases visible in the app and list every setting grouped by topic, so they are also templates for own configs:

| Config | Seen in the app |
| --- | --- |
| `overheat` | joint stays hot: red joint, overheating warning, tab title |
| `low-battery` | battery below 30 %, red battery card |
| `charging` | battery charges |
| `offline` | robot unavailable, last known values in grey |
| `flaky` | every third motion or speech command fails during runs |
| `fast` | instant motion and speech without overheating, for clicking through choreography runs |

Order of precedence: flags, then the config file, then `NAO_FAKE_*` in `.env`, then defaults. In `.env`, `NAO_FAKE_CONFIG` takes the name of a ready config.

### What is simulated

| Module | Behaviour |
| --- | --- |
| `ALMotion` | 26 joints of NAO V6, stores angles and stiffness, motion takes its interpolation time |
| `ALTextToSpeech` | logs text and language, takes about 0.35 s per word |
| `ALMemory` | joint temperature, temperature status, position and current, battery charge and charging flag |
| `ALSystem` | name `Fake NAO`, NAOqi version |
| `ALBattery`, `ALAudioDevice` | battery charge over time, volume |

Joint temperatures depend on the joint (legs are warmer), slowly change over time, rise when a joint moves and cool down afterwards. Status is `1` from 70 °C and `2` from 78 °C. Only methods naoRobotAPI calls are simulated, other modules fail like on NAOqi with `Can't find service`.

### Extending

- New setting: one line in `SETTINGS` in `fake_nao/config.py`, the script flag, validation and config files take it from there; add it to the ready configs and the table above.
- New NAOqi module or method: a class with `@service("ALName")` in `fake_nao/services.py`; commands that change the robot go through `_command`, so they are logged, can fail and take time.
- New `ALMemory` key: one line in `ROBOT_KEYS` or `JOINT_SENSORS` in `fake_nao/robot.py`.

The simulator runs on Python 2.7 in the container and on Python 3 in the offline tests (`services/naoRobotAPI/tests/test_fake_nao.py`, `tests/test_fake_nao_script.py`).
