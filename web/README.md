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
- `VITE_LLM_API_BASE`, `VITE_LLM_API_KEY`: LLM endpoint and key. Without the key, the calorie estimate and exercise description are off and voice commands use keyword matching.

## Structure

- `pages/`: one file per route.
- `components/ui/`: shared UI components.
- `components/layout/`: page and navigation.
- `components/editor/`, `components/exercise/`, `components/voice/`: feature components.
- `hooks/`: React hooks.
- `lib/`: API calls and helpers without UI.

## Choreography editor

The choreography editor uses maxGraph.

- Drag the circle at the right edge of a state onto a destination to create
  a transition or move its existing outgoing transition to a new destination.
  Rename it in the inspector. The transition can also point back to its source.
- Zoom at the pointer with the mouse wheel or a trackpad pinch.
- Transitions without saved bend points route automatically around states.
  Select an arrow and drag an outlined handle to add a bend, or drag an
  target endpoint to connect the arrow to another state. Hold Shift and drag
  from the source connector to reconnect the selected arrow's source.
  Changing an endpoint resets manual bends and routes the transition automatically.
- Drag the round Start marker to position it. Its position is saved in this
  browser. Drag the tip of its arrow to another state or change the initial
  state in the inspector.
- Select a state or transition and press Delete or Backspace to remove it.
  Choose a different initial state before removing the current one.
- During a run, the graph is read-only. When the run is waiting, click an
  available transition or another state to advance.

The editor saves positions and bend points through the choreography API.
maxGraph is distributed under [Apache License 2.0](public/licenses/maxgraph-LICENSE.txt).
