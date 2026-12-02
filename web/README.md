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

```sh
npx playwright install chromium --only-shell
npm test
```

The browser tests start their own Vite server and stub the backend.

## Environment

- `VITE_API_BASE`: backend URL, empty means same origin.
- `VITE_LLM_API_BASE`, `VITE_LLM_API_KEY`: LLM endpoint and key. Without the key, the calorie estimate and exercise description are off and voice commands use keyword matching.

## Structure

- `pages/`: one file per route.
- `components/ui/`: shared UI components.
- `components/layout/`: page and navigation.
- `components/editor/`, `components/exercise/`, `components/voice/`: feature components.
- `hooks/`: React hooks.
- `lib/`: API calls and helpers without UI.

## Choreography editor

The choreography page uses maxGraph by default. Append `?editor=reactflow` to a
choreography page URL to open the previous editor with the same graph.

- Hover over a state and drag its right connector to a destination, then name
  the transition. A state can also transition to itself.
- Select a transition and drag a segment to add a bend. Drag a bend to move it,
  or right-click it to remove it. Select a state or transition and press
  Delete or Backspace to remove it. Choose a different initial state in the
  inspector before removing the current initial state, marked with a house.
- During a run, the graph is read-only. When the run is waiting, click an
  available transition or another state to advance.

Both editors save positions and bend points through the same choreography API.
maxGraph is distributed under [Apache License 2.0](public/licenses/maxgraph-LICENSE.txt).
