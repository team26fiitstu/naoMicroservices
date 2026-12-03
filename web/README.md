# Web

React, TypeScript, Vite, Tailwind, shadcn/ui.

## Run

```sh
npm ci
npm run dev
```

Requests go to the backend through the Vite proxy (`vite.config.ts`), so the services must be running on ports 7000, 7001, 5000, 8000 and 9901, for example via Docker Compose from the repository root.

## Check

```sh
npm run lint
npm run build
```

`build` also runs the TypeScript check.

## Environment

- `VITE_API_BASE`: backend URL, empty means same origin.

LLM requests go through task-specific `voiceCommandAPI` endpoints. The frontend sends transcripts or frame angles; all prompts, allowed pose names, motion summaries and provider credentials are managed by the backend.

| Endpoint | Request data | Response |
| --- | --- | --- |
| `POST /llm/voice-commands` | `transcript` | `commands` array |
| `POST /llm/edit-command` | `transcript`, `frame_count` | `pose`, `frame`, `side` (nullable) |
| `POST /llm/exercise-description` | `frames`: array of `{ angles: { jointName: radians } }` | `description` |
| `POST /llm/calorie-estimate` | Same frame structure | `calories` |

Transcripts are limited to 4,000 characters, and requests support up to 10,000 frames. Angles must be finite numbers under known NAO joint names. Backend output validation filters unknown voice command names while preserving valid commands, their order and repetitions. It validates supported edit poses, frame bounds, insertion sides, description length and positive finite calorie estimates. Invalid input returns `400`, missing configuration returns `503`, and provider failures or invalid model output return `502`. The generic `/llm/completion` endpoint has been removed; deploy the frontend and backend together.

Set `LLM_API_KEY` in the repository root `.env` (or the backend process environment). `LLM_API_BASE` and `LLM_MODEL` are optional backend settings. `/llm/status` reports only whether the backend is configured, without checking the provider. Voice and exercise pages share one cached check per browser page load to initialize the badge as `AI` or `Bez AI`. After that, a successful voice request sets `AI`, even if it recognizes no commands and keyword fallback is used. A failed request sets `Bez AI`; later requests can retry and restore `AI` after success. Closing and reopening the voice editor preserves the page's badge state. There is no polling, focus refresh, or repeated status request.

Description generation and calorie estimation check the cached configuration before starting a request or showing a loading state. Without a configured key, these optional requests are skipped. Voice requests still go directly to the backend and use keyword fallback on failure. No provider credentials are needed when building the web image.

## Structure

- `pages/`: one file per route.
- `components/ui/`: shared UI components.
- `components/layout/`: page and navigation.
- `components/editor/`, `components/exercise/`, `components/robot/`, `components/voice/`: feature components.
- `hooks/`: React hooks.
- `lib/`: API calls and helpers without UI.
