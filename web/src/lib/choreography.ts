import { api } from "@/lib/api";

// state is exercise placed in graph, same exercise allowed in several states, x and y only for editor
export type ChoreographyState = { id: string; exercise_id: string; label: string; x: number; y: number };
export type BendPoint = { x: number; y: number };
// Keep bends near each end with that end while distributing movement across the route.
export function moveBendPoints(points: BendPoint[], from: BendPoint, to: BendPoint, nextFrom: BendPoint, nextTo: BendPoint) {
  const dxFrom = nextFrom.x - from.x;
  const dyFrom = nextFrom.y - from.y;
  const dxTo = nextTo.x - to.x;
  const dyTo = nextTo.y - to.y;
  if (!dxFrom && !dyFrom && !dxTo && !dyTo) return points;
  return points.map((point) => {
    const fromDistance = Math.hypot(point.x - from.x, point.y - from.y);
    const toDistance = Math.hypot(point.x - to.x, point.y - to.y);
    const weight = fromDistance + toDistance > 0 ? fromDistance / (fromDistance + toDistance) : 0.5;
    return {
      x: point.x + dxFrom * (1 - weight) + dxTo * weight,
      y: point.y + dyFrom * (1 - weight) + dyTo * weight,
    };
  });
}

export const OUTGOING_TRANSITION_LIMIT = "Stav môže mať najviac jeden odchádzajúci prechod.";

type Transition = { id: string; from: string; to: string; label: string; bend_points?: BendPoint[] };

export type Choreography = {
  id: string;
  name: string;
  initial_state: string;
  states: ChoreographyState[];
  transitions: Transition[];
  created_at: string;
  updated_at: string;
};

export type ChoreographySummary = Pick<Choreography, "id" | "name" | "created_at" | "updated_at"> & { state_count: number };

// what side panel shows, transitions selectable for transition editing
export type GraphSelection = { kind: "state" | "transition"; id: string } | null;

const GRID_COLUMNS = 4;
const GRID_STEP = { x: 240, y: 120 };

// first grid cell no state is near, so new state does not cover moved or remaining ones
export function nextStatePosition(states: ChoreographyState[]) {
  const taken = (x: number, y: number) =>
    states.some((s) => Math.abs(s.x - x) < GRID_STEP.x && Math.abs(s.y - y) < GRID_STEP.y);
  for (let cell = 0; ; cell++) {
    const x = (cell % GRID_COLUMNS) * GRID_STEP.x;
    const y = Math.floor(cell / GRID_COLUMNS) * GRID_STEP.y;
    if (!taken(x, y)) return { x, y };
  }
}

type GraphFields = Pick<Choreography, "name" | "initial_state" | "states" | "transitions">;

// label of state by id, id itself when state is gone
export const stateLabel = (graph: Choreography, stateId: string) =>
  graph.states.find((s) => s.id === stateId)?.label ?? stateId;

// label must be unique in graph, number added when taken: "Odpočinok 2"
function uniqueLabel(items: { label: string }[], base: string, numberFirst = false) {
  const taken = new Set(items.map(({ label }) => label));
  for (let n = 1; ; n++) {
    const label = n === 1 && !numberFirst ? base : `${base} ${n}`;
    if (!taken.has(label)) return label;
  }
}

// next id after highest sN, label numbered when taken
export function newState(states: ChoreographyState[], exerciseId: string, label: string): ChoreographyState {
  const last = Math.max(0, ...states.map((s) => Number(s.id.match(/^s(\d+)$/)?.[1] ?? 0)));
  return { id: `s${last + 1}`, exercise_id: exerciseId, label: uniqueLabel(states, label), ...nextStatePosition(states) };
}

export function newTransition(transitions: Transition[], from: string, to: string): Transition {
  // Random IDs avoid reusing a deleted transition's identity. getRandomValues also works over HTTP.
  const id = `t-${Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
  return { id, from, to, label: uniqueLabel(transitions, "Prechod", true) };
}

export const listChoreographies = () => api<ChoreographySummary[]>("/choreography/list");

export const getChoreography = (id: string) => api<Choreography>(`/choreography/${id}`);

export const createChoreography = (graph: GraphFields) =>
  api<Choreography>("/choreography/create", { method: "POST", json: graph });

// whole graph replaced, server keeps id and timestamps
export async function saveChoreography({ id, name, initial_state, states, transitions }: Choreography) {
  const saved = await api<Choreography>(`/choreography/${id}`, { method: "PUT", json: { name, initial_state, states, transitions } });
  const returned = new Map(saved?.transitions?.map((transition) => [transition.id, transition.bend_points]));
  for (const { id, bend_points } of transitions) {
    if (!bend_points) continue;
    const points = returned.get(id) ?? [];
    if (points.length !== bend_points.length ||
        bend_points.some((point, index) => point.x !== points[index]?.x || point.y !== points[index]?.y)) {
      throw new Error("Server neuložil body ohybu. Aktualizujte službu konfigurácie cvičení.");
    }
  }
  return saved;
}

// list has no graph, so it is loaded first
export async function renameChoreography(id: string, name: string) {
  return saveChoreography({ ...(await getChoreography(id)), name });
}

export const deleteChoreography = (id: string) => api(`/choreography/${id}`, { method: "DELETE" });
