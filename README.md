# Repository Structure

```
naoMicroservices/
├── docs/                           # Documentation and setup guides
├── k8s/                            # Kubernetes manifests
├── samples/
│   ├── input/                      # Input files (audio, video, images)
│   │   ├── images/
│   │   └── videos/
│   ├── processed/                  # Processed data and extracted frames
│   └── exercises/                  # Example exercises
├── scripts/                        # Utility and helper scripts
├── services/                       # Backend microservices
│   ├── audioToTextConverter/
│   ├── common/                     # Shared modules copied into service images
│   ├── exerciseConfigService/
│   ├── naoRobotAPI/
│   ├── skeletonFinderAPI/
│   ├── translator/
│   ├── voiceCommandAPI/
│   └── ...
├── web/                            # Web application
├── .env.example
├── .gitignore
├── Makefile
├── README.md
├── docker-compose.dev.yml
└── docker-compose.build.yml
```

# Autonomous Python tests

From the repository root, run the offline tests with Python 3.12:

```sh
python3 -m venv /tmp/nao-offline-venv
/tmp/nao-offline-venv/bin/python -m pip install -r tests/requirements-offline.txt
/tmp/nao-offline-venv/bin/python -m pytest -q
```

`pytest.ini` discovers tests in `tests/` and `services/*/tests/`. Tests in `manual/` need a prepared environment and are excluded. The offline suite uses stubs and does not connect to a robot.

# Docker Compose

GitHub Actions publishes images from `master` to the GitHub Container Registry of the repository owner: `ghcr.io/team26fiitstu` in this repository, `ghcr.io/<owner>` in another fork. To run images from another namespace, set `REGISTRY` in `.env` (default `ghcr.io/team26fiitstu`). Use `TAG=sha-<commit>` for a specific version or `TAG=latest` for the latest published set. Pull requests build changed images without publishing.

Requires Docker Engine/Desktop with Compose v2.24+. Run from the repository root:

```sh
cp .env.example .env
docker compose -f docker-compose.dev.yml config --quiet
docker compose -f docker-compose.dev.yml up --build
```

On PowerShell, use `Copy-Item .env.example .env`. Open http://localhost:8090.

To use prebuilt images with the configured `REGISTRY` and `TAG`:

```sh
docker compose -f docker-compose.dev.yml pull
docker compose -f docker-compose.dev.yml up --no-build
```

Stop the services:

```sh
docker compose -f docker-compose.dev.yml down
```

View logs:

```sh
docker compose -f docker-compose.dev.yml logs -f
```

The first build downloads dependencies and the pose model. Audio transcription may download additional speech models. Choregraphe or a physical NAO must be prepared separately.

# Environment configuration

Copy the root `.env.example` to `.env` and edit only that file. Nested `.env` files are no longer used. Do not commit `.env`.

| Variable | Purpose | Default |
| --- | --- | --- |
| `NAO_IP` | NAOqi address | `host.docker.internal` |
| `NAO_PORT` | NAOqi port | `9559` |
| `REGISTRY` | Docker image namespace | `ghcr.io/team26fiitstu` |
| `TAG` | Docker image tag | `latest` |
| `EXERCISES_HOST_DIR` | Exercise directory on the host | `./exercises` |
| `TEMPERATURE_LOG_HOST_DIR` | Joint temperature log directory on the host | `./logs/temperature` |
| `LLM_API_KEY` | Backend LLM provider key; empty disables AI features | empty |
| `LLM_API_BASE` | Backend LLM provider base URL | `https://litellm.blockfinlab.xyz` |
| `LLM_MODEL` | Backend LLM model | `gpt-5.4-fiit` |
| `HTTP_RETRY_MAX_ATTEMPTS` | Total attempts for inter-service HTTP calls | `3` |
| `HTTP_RETRY_BACKOFF_SECONDS` | Initial delay between retries | `1` |
| `HTTP_RETRY_BACKOFF_FACTOR` | Backoff multiplier after each attempt | `2` |
| `HTTP_RETRY_MAX_BACKOFF_SECONDS` | Upper bound for a single retry delay | `10` |
| `HTTP_RETRY_STATUS_CODES` | HTTP statuses that trigger a retry (comma-separated) | `429,500,502,503,504` |

Compose and Python service entry points read the root `.env` automatically; existing process variables take precedence. Without Docker, NAO API maps `host.docker.internal` to `127.0.0.1` for Choregraphe.

LLM voice parsing, exercise descriptions and calorie estimates use `voiceCommandAPI`. Set `LLM_API_KEY` in the root `.env` and recreate that service to enable them; the same prebuilt web image works with or without AI. Remove any old LLM settings from `web/.env` and configure the backend instead. Without the key, voice commands retain keyword matching. In Kubernetes, provide `LLM_API_KEY` in the optional `voicecommandapi-llm` Secret; set `LLM_API_BASE` and `LLM_MODEL` on the deployment to override their defaults.

Shared Python modules live in `services/common/` (currently `http_retry.py`). The Docker builds of `translatorapi`, `voicecommandapi`, and `exercise-config-service` copy them from the named build context `common` into each image. When running a service directly without Docker, add `services/common` to `PYTHONPATH`:

```sh
PYTHONPATH=services/common python services/translator/nao_pose_service.py
```

The shared module is injected with Compose `additional_contexts` (`common=./services/common`), which requires Docker Compose v2.17 or newer (the v2.24+ requirement above already covers it). Tests for the shared module live in `services/common/tests/`.

All HTTP calls between services go through a shared retry helper: a temporarily unavailable peer is retried `HTTP_RETRY_MAX_ATTEMPTS` times with an exponentially growing delay. When every attempt fails, a clear error is logged and returned to the caller (typically as `502` with the failure detail).

Calls with side effects or non-repeatable outcomes (`setPose`, `applyVoiceLine`, `pose_from_video`, `DELETE /exercise/<id>`) are not idempotent, so they pass `idempotent=False`: they are retried only when the request provably never left the client (connection refused, DNS failure, connect timeout) and never on read timeouts, aborted connections or `5xx`/`429` responses. A repeated `DELETE` would return `404` for an exercise that was already deleted. `applyVoiceLine` is never retried (`max_attempts=1`). `GET`, `PUT` (config/sequence set values) and the frame-image upload (overwrites the file) keep the full retry behaviour. `POST /exercise/create` is also fully retried: the translator sends one `Idempotency-Key` header with every attempt, and exerciseConfigService returns the exercise already created with that key (`200`, `Idempotent-Replayed: true`) instead of creating a duplicate. Reusing a key with a different body returns `409`. Keys are recorded in `EXERCISES_DIR/_idempotency/`.

## Keyboard control for choreographies

With the services running, start a choreography from an interactive terminal:

```sh
python3 scripts/choreography_keyboard.py <choreography-id>
```

The program loads state labels from the choreography API and starts the run
through the translator API. Press `1`–`9` to signal the corresponding outgoing
transition; `0` selects the tenth transition. API errors during the run are
printed without sending a stop signal. Press `q` or Ctrl+C to stop the run; the
controller exits when it detects that the run was stopped elsewhere. To use
non-default API addresses, pass `--api-url http://host:7000` and
`--choreography-api-url http://host:7001`, or set `TRANSLATOR_API_URL` and
`CHOREOGRAPHY_API_URL`.

## Robot configuration

Real robot:

```
NAO_IP=10.62.44.100
NAO_PORT=9561
```

Choregraphe:

```
NAO_IP=host.docker.internal
NAO_PORT=9559
```

Simulated robot, without a robot or Choregraphe:

```sh
python3 scripts/fake_nao.py
python3 scripts/fake_nao.py --battery 20 --overheat constant
python3 scripts/fake_nao.py --config offline
```

All flags (battery, overheating joint, command time and failures, virtual or unreachable robot) and ready configs are described in [services/naoRobotAPI/README.md](services/naoRobotAPI/README.md#simulated-robot) and `--help`.

Apply changes:

```docker compose -f docker-compose.dev.yml up -d naorobotapi```

## Dedicated disk location

Set `EXERCISES_HOST_DIR` in the root `.env` to the existing exercise directory. The default `./exercises` creates a new empty store.

Set `TEMPERATURE_LOG_HOST_DIR` to store joint temperature logs outside the repository. The default is `./logs/temperature`.

# Joint temperature logging

`naoRobotAPI` can read and log NAO joint temperatures during exercises. Logs are written to `TEMPERATURE_LOG_HOST_DIR` (default `logs/temperature/`). The **Robot** page of the web app shows the temperatures live and starts, stops, downloads and deletes the logs. See [docs/joint-temperature-logging.md](docs/joint-temperature-logging.md).
