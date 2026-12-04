import { api } from "@/lib/api";

export type ChoreographyVoiceLine = { text: string; lang: string; speed: number };
type StateBase = {
  id: string;
  label: string;
  x: number;
  y: number;
};
export type ChoreographyState = StateBase & (
  | { exercise_id: string; pose?: never; voice_line?: never }
  | { exercise_id?: never; pose: string; voice_line?: never }
  | { exercise_id?: never; pose?: never; voice_line: ChoreographyVoiceLine }
);
export type ActionStateContent = { pose: string; voice_line?: never } | { pose?: never; voice_line: ChoreographyVoiceLine };
type Transition = { id: string; from: string; to: string; label: string };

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
// created: just added, side panel focuses its name
export type GraphSelection = { kind: "state" | "transition"; id: string; created?: boolean } | null;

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

// free label, number added when taken: "Odpočinok 2", "Prechod 2"
function uniqueLabel(items: { label: string }[], base: string) {
  const taken = new Set(items.map((item) => item.label));
  for (let n = 1; ; n++) {
    const label = n === 1 ? base : `${base} ${n}`;
    if (!taken.has(label)) return label;
  }
}

function newStateIdentityAndPosition(states: ChoreographyState[], label: string) {
  const last = Math.max(0, ...states.map((s) => Number(s.id.match(/^s(\d+)$/)?.[1] ?? 0)));
  return { id: `s${last + 1}`, label: uniqueLabel(states, label), ...nextStatePosition(states) };
}

// next id after highest sN, label numbered when taken
export function newState(states: ChoreographyState[], exerciseId: string, label: string): ChoreographyState {
  return { ...newStateIdentityAndPosition(states, label), exercise_id: exerciseId };
}

export function newActionState(
  states: ChoreographyState[],
  content: ActionStateContent,
  label: string,
): ChoreographyState {
  return {
    ...newStateIdentityAndPosition(states, label),
    ...content,
  };
}

// next id after highest tN, label numbered like state labels
export function newTransition(transitions: Transition[], from: string, to: string): Transition {
  const last = Math.max(0, ...transitions.map((t) => Number(t.id.match(/^t(\d+)$/)?.[1] ?? 0)));
  return { id: `t${last + 1}`, from, to, label: uniqueLabel(transitions, "Prechod") };
}

const LANE = 80;
const LOOP_STEP = 32;

// transitions between same two states spread into lanes around straight line, one alone stays straight, two opposite curve apart
export function laneBends(transitions: Transition[]) {
  const pairs = new Map<string, Transition[]>();
  for (const t of transitions) {
    const key = [t.from, t.to].sort().join(" ");
    pairs.set(key, [...(pairs.get(key) ?? []), t]);
  }
  const bends = new Map<string, number>();
  for (const pair of pairs.values()) {
    pair.forEach((t, i) => {
      if (t.from === t.to) return bends.set(t.id, i * LOOP_STEP);
      // lane counted for one direction, reverse direction flips curve side, so sign flipped back
      const lane = (i - (pair.length - 1) / 2) * LANE;
      bends.set(t.id, t.from < t.to ? lane : -lane);
    });
  }
  return bends;
}

export const listChoreographies = () => api<ChoreographySummary[]>("/choreography/list");

export const getChoreography = (id: string) => api<Choreography>(`/choreography/${id}`);

export const createChoreography = (graph: GraphFields) =>
  api<Choreography>("/choreography/create", { method: "POST", json: graph });

// whole graph replaced, server keeps id and timestamps
export const saveChoreography = ({ id, name, initial_state, states, transitions }: Choreography) =>
  api<Choreography>(`/choreography/${id}`, { method: "PUT", json: { name, initial_state, states, transitions } });

// list has no graph, so it is loaded first
export async function renameChoreography(id: string, name: string) {
  return saveChoreography({ ...(await getChoreography(id)), name });
}

export const deleteChoreography = (id: string) => api(`/choreography/${id}`, { method: "DELETE" });
