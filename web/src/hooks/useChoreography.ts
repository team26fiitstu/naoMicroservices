import { useCallback, useEffect, useRef, useState } from "react";
import { getChoreography, newActionState, newState, newTransition, saveChoreography, type ActionStateContent, type Choreography, type ChoreographyState } from "@/lib/choreography";
import { exerciseDisplayName } from "@/lib/exerciseName";
import { listExercises, type ExerciseRef, type ExerciseSummary } from "@/lib/exercises";
import { poseLabel } from "@/lib/poses";
import { failureText } from "@/lib/errors";
import { useStatus } from "@/hooks/useStatus";

// choreography graph with its exercises, every change saved as whole graph
export function useChoreography(id: string) {
  const [graph, setGraph] = useState<Choreography | null>(null);
  const [exercises, setExercises] = useState<ExerciseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const { status, show: showStatus } = useStatus();
  // latest graph for changes made after awaits, render closure may be stale
  const latest = useRef<Choreography | null>(null);
  // saves sent one after another, so older graph never overwrites newer one on server
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const show = (next: Choreography | null) => {
    latest.current = next;
    setGraph(next);
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [loaded, list] = await Promise.all([getChoreography(id), listExercises()]);
      latest.current = loaded;
      setGraph(loaded);
      setExercises(list);
      setFailed(false);
    } catch (err) {
      showStatus("error", failureText("Načítanie choreografie zlyhalo", err));
      setFailed(!latest.current);
    } finally {
      setLoading(false);
    }
  }, [id, showStatus]);

  useEffect(() => { load(); }, [load]);

  // change applied to latest graph, shown at once, server copy reloaded when save fails
  const update = async (change: (graph: Choreography) => Choreography) => {
    if (!latest.current) return false;
    const next = change(latest.current);
    show(next);
    const save = queue.current.then(() => saveChoreography(next));
    queue.current = save.catch(() => {});
    try {
      await save;
      return true;
    } catch (err) {
      showStatus("error", failureText("Uloženie zlyhalo", err));
      // reload after queued saves finish, so screen shows final server copy
      queue.current.then(load);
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
    update((g) => ({ ...g, states: g.states.map((s) => (s.id === stateId ? { ...s, x, y } : s)) }));

  const addState = (exercise: ExerciseRef) =>
    update((g) => ({ ...g, states: [...g.states, newState(g.states, exercise.id, exerciseDisplayName(exercise.name))] }));

  const addActionState = (content: ActionStateContent) => {
    const baseLabel = content.pose
      ? poseLabel(content.pose)
      : (content.voice_line?.text.trim().split(/\s+/).slice(0, 5).join(" ") ?? "Hlasová replika").slice(0, 32);
    return update((g) => ({ ...g, states: [...g.states, newActionState(g.states, content, baseLabel)] }));
  };

  const updateActionState = (stateId: string, content: ActionStateContent) =>
    update((g) => ({
      ...g,
      states: g.states.map((state) => {
        if (state.id !== stateId || state.exercise_id) return state;
        const base = { id: state.id, label: state.label, x: state.x, y: state.y };
        if (content.pose) return { ...base, pose: content.pose };
        if (content.voice_line) return { ...base, voice_line: content.voice_line };
        throw new Error("Action state content must contain a pose or voice line.");
      }),
    }));

  const changeExercise = (stateId: string, exerciseId: string) =>
    update((g) => ({
      ...g,
      states: g.states.map((state) => state.id === stateId
        ? { id: state.id, label: state.label, x: state.x, y: state.y, exercise_id: exerciseId }
        : state),
    }));

  // copy with same exercise, label numbered, transitions not copied
  const duplicateState = (stateId: string) =>
    update((g) => {
      const state = g.states.find((s) => s.id === stateId);
      if (!state) return g;
      let copy: ChoreographyState;
      if (state.exercise_id) copy = newState(g.states, state.exercise_id, state.label);
      else if (state.pose) copy = newActionState(g.states, { pose: state.pose }, state.label);
      else if (state.voice_line) copy = newActionState(g.states, { voice_line: state.voice_line }, state.label);
      else throw new Error("State content is missing.");
      return { ...g, states: [...g.states, copy] };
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

  // several transitions between same states allowed, returns id so new one can be selected
  const addTransition = (from: string, to: string) => {
    if (!latest.current) return null;
    const transition = newTransition(latest.current.transitions, from, to);
    update((g) => ({ ...g, transitions: [...g.transitions, transition] }));
    return transition.id;
  };

  const renameTransition = (transitionId: string, label: string) =>
    update((g) => ({ ...g, transitions: g.transitions.map((t) => (t.id === transitionId ? { ...t, label } : t)) }));

  const removeTransition = (transitionId: string) =>
    update((g) => ({ ...g, transitions: g.transitions.filter((t) => t.id !== transitionId) }));

  // initial state stays, graph needs it
  const removeState = (stateId: string) =>
    update((g) => stateId === g.initial_state ? g : {
      ...g,
      states: g.states.filter((s) => s.id !== stateId),
      transitions: g.transitions.filter((t) => t.from !== stateId && t.to !== stateId),
    });

  const setInitialState = (stateId: string) => update((g) => ({ ...g, initial_state: stateId }));

  return { graph, exercises, loading, failed, reload: load, status, showStatus, rename, renameState, addTransition, renameTransition, removeTransition, moveState, addState, addActionState, updateActionState, addNewExercise, removeState, setInitialState, changeExercise, duplicateState };
}
