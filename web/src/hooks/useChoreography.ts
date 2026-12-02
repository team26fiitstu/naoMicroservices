import { useCallback, useEffect, useRef, useState } from "react";
import { getChoreography, moveBendPoints, newState, newTransition, OUTGOING_TRANSITION_LIMIT, saveChoreography, type BendPoint, type Choreography } from "@/lib/choreography";
import { exerciseDisplayName } from "@/lib/exerciseName";
import { listExercises, type ExerciseRef, type ExerciseSummary } from "@/lib/exercises";
import { failureText } from "@/lib/errors";
import { useStatus } from "@/hooks/useStatus";

// choreography graph with its exercises, every change saved as whole graph
export function useChoreography(id: string) {
  const [graph, setGraph] = useState<Choreography | null>(null);
  const [exercises, setExercises] = useState<ExerciseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "pending" | "recoveryFailed">("saved");
  const { status, show: showStatus } = useStatus();
  // latest graph for changes made after awaits, render closure may be stale
  const latest = useRef<Choreography | null>(null);
  const persisted = useRef<Choreography | null>(null);
  const recordSaved = useCallback((next: Choreography) => {
    persisted.current = next;
    if (latest.current === next) setSaveState("saved");
  }, []);
  // saves sent one after another, so older graph never overwrites newer one on server
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const show = (next: Choreography | null) => {
    latest.current = next;
    setGraph(next);
  };

  const load = useCallback(async () => {
    const previous = latest.current;
    setLoading(true);
    try {
      const [loaded, list] = await Promise.all([getChoreography(id), listExercises()]);
      // A recovery read must not replace a graph edited while it was in flight.
      if (latest.current !== previous) return;
      latest.current = loaded;
      recordSaved(loaded);
      setGraph(loaded);
      setExercises(list);
      setFailed(false);
    } catch (err) {
      showStatus("error", failureText("Načítanie choreografie zlyhalo", err));
      setFailed(!latest.current);
      if (latest.current === previous && previous && previous !== persisted.current) setSaveState("recoveryFailed");
    } finally {
      setLoading(false);
    }
  }, [id, recordSaved, showStatus]);

  const reloadAfterSaves = async (afterFailure: boolean) => {
    let pending: Promise<unknown>;
    do {
      pending = queue.current;
      await pending;
    } while (pending !== queue.current);
    if (!afterFailure || latest.current !== persisted.current) await load();
  };
  const reload = () => reloadAfterSaves(false);

  useEffect(() => { load(); }, [load]);

  // change applied to latest graph, shown at once, server copy reloaded when save fails
  const update = async (change: (graph: Choreography) => Choreography) => {
    if (!latest.current) return false;
    const next = change(latest.current);
    if (next === latest.current) return false;
    show(next);
    setSaveState("pending");
    const save = queue.current.then(async () => {
      await saveChoreography(next);
      recordSaved(next);
    });
    queue.current = save.catch(() => {});
    try {
      await save;
      return true;
    } catch (err) {
      showStatus("error", failureText("Uloženie zlyhalo", err));
      // reload after queued saves finish, so screen shows final server copy
      void reloadAfterSaves(true);
      return false;
    }
  };

  const rename = (name: string) => update((g) => ({ ...g, name }));

  // label unique in graph, exercise itself keeps its name
  const renameState = (stateId: string, label: string) => {
    if (latest.current?.states.some((s) => s.id !== stateId && s.label === label)) {
      showStatus("error", `Stav „${label}“ už v choreografii je.`);
      return Promise.resolve(false);
    }
    return update((g) => ({ ...g, states: g.states.map((s) => (s.id === stateId ? { ...s, label } : s)) }));
  };

  const moveState = (stateId: string, x: number, y: number) =>
    update((g) => {
      const byId = new Map(g.states.map((state) => [state.id, state]));
      const moved = byId.get(stateId);
      if (!moved || (moved.x === x && moved.y === y)) return g;
      const position = { x, y };
      return {
        ...g,
        states: g.states.map((state) => state.id === stateId ? { ...state, ...position } : state),
        transitions: g.transitions.map((transition) => {
          if (!transition.bend_points?.length || (transition.from !== stateId && transition.to !== stateId)) return transition;
          const from = byId.get(transition.from);
          const to = byId.get(transition.to);
          if (!from || !to) return transition;
          const bend_points = moveBendPoints(transition.bend_points, from, to,
            from.id === stateId ? position : from, to.id === stateId ? position : to);
          return { ...transition, bend_points };
        }),
      };
    });

  const addState = (exercise: ExerciseRef) =>
    update((g) => ({ ...g, states: [...g.states, newState(g.states, exercise.id, exerciseDisplayName(exercise.name))] }));

  const changeExercise = (stateId: string, exerciseId: string) =>
    update((g) => ({ ...g, states: g.states.map((s) => (s.id === stateId ? { ...s, exercise_id: exerciseId } : s)) }));

  // copy with same exercise, label numbered, transitions not copied
  const duplicateState = (stateId: string) =>
    update((g) => {
      const state = g.states.find((s) => s.id === stateId);
      return state ? { ...g, states: [...g.states, newState(g.states, state.exercise_id, state.label)] } : g;
    });

  // exercise created outside graph, list refreshed for its type, state added even if refresh fails
  const addNewExercise = async (exercise: ExerciseRef) => {
    try {
      setExercises(await listExercises());
    } catch (err) {
      showStatus("error", failureText("Načítanie cvičení zlyhalo", err));
    }
    return addState(exercise);
  };

  const addTransition = (from: string, to: string) => {
    const current = latest.current;
    if (!current?.states.some((state) => state.id === from) || !current.states.some((state) => state.id === to)) return null;
    if (current.transitions.some((transition) => transition.from === from)) {
      showStatus("error", OUTGOING_TRANSITION_LIMIT);
      return null;
    }
    const transition = newTransition(current.transitions, from, to);
    void update((g) => ({ ...g, transitions: [...g.transitions, transition] }));
    return transition.id;
  };

  const renameTransition = (transitionId: string, name: string) => {
    const label = name.trim();
    return update((g) => label && g.transitions.some((t) => t.id === transitionId) ? {
      ...g,
      transitions: g.transitions.map((t) => t.id === transitionId ? { ...t, label } : t),
    } : g);
  };

  const reconnectTransition = (transitionId: string, from: string, to: string) =>
    update((g) => {
      if (!g.states.some((state) => state.id === from) || !g.states.some((state) => state.id === to)) return g;
      const transition = g.transitions.find(({ id }) => id === transitionId);
      if (!transition || (transition.from === from && transition.to === to)) return g;
      if (transition.from !== from && g.transitions.some((item) => item.from === from)) {
        showStatus("error", OUTGOING_TRANSITION_LIMIT);
        return g;
      }
      return {
        ...g,
        transitions: g.transitions.map((item) => item.id === transitionId
          ? { ...item, from, to, bend_points: [] }
          : item),
      };
    });

  const setTransitionBends = (transitionId: string, bends: BendPoint[]) =>
    update((g) => g.transitions.some((transition) => transition.id === transitionId) ? {
      ...g,
      transitions: g.transitions.map((transition) => transition.id === transitionId
        ? { ...transition, bend_points: bends }
        : transition),
    } : g);

  const removeTransition = (transitionId: string) =>
    update((g) => ({ ...g, transitions: g.transitions.filter((t) => t.id !== transitionId) }));

  // initial state stays, graph needs it
  const removeState = (stateId: string) =>
    update((g) => stateId === g.initial_state || !g.states.some((s) => s.id === stateId) ? g : {
      ...g,
      states: g.states.filter((s) => s.id !== stateId),
      transitions: g.transitions.filter((t) => t.from !== stateId && t.to !== stateId),
    });

  const setInitialState = (stateId: string) => update((g) => g.states.some((s) => s.id === stateId) ? { ...g, initial_state: stateId } : g);

  const canStart = () => latest.current !== null && latest.current === persisted.current;
  return { graph, exercises, loading, failed, saveState, canStart, reload, status, showStatus, rename, renameState, addTransition, renameTransition, reconnectTransition, setTransitionBends, removeTransition, moveState, addState, addNewExercise, removeState, setInitialState, changeExercise, duplicateState };
}
