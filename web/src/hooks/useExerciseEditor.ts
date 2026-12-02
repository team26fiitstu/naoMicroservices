import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { generateExerciseDescription, estimateExerciseCalories, isLlmConfigured } from "@/lib/llm";
import { failureText } from "@/lib/errors";
import { updateExercise } from "@/lib/exercises";
import { pluralSk } from "@/lib/plural";
import { poseLabel, type PoseCommand } from "@/lib/poses";
import { normalizeFrame, type Frame, type RawFrame } from "@/lib/frames";
import { useExerciseRun } from "@/hooks/useExerciseRun";
import { useStatus } from "@/hooks/useStatus";

// saved exercise in editor: frames, AI estimates and all backend calls, frame count shown only when just created
export function useExerciseEditor(exerciseId: string, created = false) {
  const [frames, setFrames] = useState<Frame[]>([]);
  const [poses, setPoses] = useState<PoseCommand[]>([]);
  const { status, show: showStatus } = useStatus();
  // true from start, so empty state does not flash before first load
  const [loadingFrames, setLoadingFrames] = useState(true);
  // exercise could not be loaded at all, unlike exercise without frames
  const [failed, setFailed] = useState(false);
  const exerciseRun = useExerciseRun(showStatus);
  const [insertingAt, setInsertingAt] = useState<number | null>(null);
  const [deletingAt, setDeletingAt] = useState<number | null>(null);
  const [exerciseName, setExerciseName] = useState("");
  const [calories, setCalories] = useState<number | null>(null);
  const [caloriesLoading, setCaloriesLoading] = useState(false);
  const [description, setDescription] = useState<string | null>(null);
  const [descLoading, setDescLoading] = useState(false);
  // frame idx to pose name, for frames inserted from pose registry
  const [poseFrameMap, setPoseFrameMap] = useState<Record<number, string>>({});

  const generateDescription = useCallback(async (frameList: Frame[]) => {
    if (!frameList.length || !(await isLlmConfigured())) return;
    setDescLoading(true);
    try {
      const { description: text } = await generateExerciseDescription(frameList);
      const desc = text?.trim();
      if (desc) {
        setDescription(desc);
        await updateExercise(exerciseId, { description: desc });
      }
    } catch {
      // best-effort, errors not shown
    } finally {
      setDescLoading(false);
    }
  }, [exerciseId]);

  const estimateCalories = useCallback(async (frameList: Frame[]) => {
    if (!frameList.length || !(await isLlmConfigured())) return;
    setCaloriesLoading(true);
    try {
      const { calories: estimate } = await estimateExerciseCalories(frameList);
      const kcal = Number(estimate);
      if (!isNaN(kcal) && kcal > 0) {
        setCalories(kcal);
        await updateExercise(exerciseId, { calories: kcal });
      }
    } catch {
      // best-effort, errors not shown
    } finally {
      setCaloriesLoading(false);
    }
  }, [exerciseId]);

  // frames, then name and stored estimates, missing estimates generated; null when request failed
  const loadFrames = useCallback(async (quiet = false): Promise<Frame[] | null> => {
    setLoadingFrames(true);
    try {
      const data = await api<RawFrame[] | { frames?: RawFrame[] }>(`/exercise/${exerciseId}/frames`);
      const loaded = (Array.isArray(data) ? data : data.frames ?? []).map(normalizeFrame);
      setFrames(loaded);
      // rebuilt from server so stale entries for reused indices don't bleed through
      setPoseFrameMap(Object.fromEntries(
        loaded.filter((f) => f.pose_name).map((f) => [f.idx, f.pose_name!]),
      ));
      api<{ name?: string; calories?: number; description?: string }>(`/exercise/${exerciseId}`)
        .then((cfg) => {
          if (cfg.name) setExerciseName(cfg.name);
          if (cfg.calories != null) setCalories(cfg.calories);
          else estimateCalories(loaded);
          if (cfg.description) setDescription(cfg.description);
          else generateDescription(loaded);
        })
        .catch(() => {});
      if (!quiet) showStatus("success", `${pluralSk(loaded.length, "Načítaná", "Načítané", "Načítaných")} ${loaded.length} ${pluralSk(loaded.length, "snímka", "snímky", "snímok")}.`);
      return loaded;
    } catch (err) {
      showStatus("error", failureText("Načítanie snímok zlyhalo", err));
      return null;
    } finally {
      setLoadingFrames(false);
    }
  }, [exerciseId, showStatus, estimateCalories, generateDescription]);

  // first load or retry after failure
  const reload = useCallback(async (quiet = false) => setFailed((await loadFrames(quiet)) === null), [loadFrames]);

  // page keyed by id, loaded once on open
  useEffect(() => {
    reload(!created);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    api<string[] | { commands?: string[] }>("/commands")
      .then((data) => {
        // string[], { commands: string[] } or keyed object
        const names = Array.isArray(data) ? data : Array.isArray(data.commands) ? data.commands : Object.keys(data);
        setPoses(names.map((name) => ({ name })));
      })
      .catch(() => {/* poses not critical at startup */});
  }, []);

  // position is index in sequence where new frame goes
  const insertPose = useCallback(async (position: number, poseName: string) => {
    setInsertingAt(position);
    const oldIdxs = new Set(frames.map((f) => f.idx));
    try {
      await api(`/exercise/${exerciseId}/frame/from_pose`, { method: "POST", json: { pose_name: poseName, position } });
      const newFrames = await loadFrames(true);
      if (!newFrames) return;
      const newFrame = newFrames.find((f) => !oldIdxs.has(f.idx));
      if (newFrame) setPoseFrameMap((prev) => ({ ...prev, [newFrame.idx]: poseName }));
      generateDescription(newFrames);
      showStatus("success", `Póza „${poseLabel(poseName)}“ vložená.`);
    } catch (err) {
      showStatus("error", failureText("Vloženie zlyhalo", err));
    } finally {
      setInsertingAt(null);
    }
  }, [exerciseId, frames, loadFrames, generateDescription, showStatus]);

  const deleteFrame = useCallback(async (frameIdx: number) => {
    setDeletingAt(frameIdx);
    try {
      await api(`/exercise/${exerciseId}/frame/${frameIdx}`, { method: "DELETE" });
      const remaining = frames.filter((f) => f.idx !== frameIdx);
      setFrames(remaining);
      generateDescription(remaining);
      showStatus("success", "Snímka odstránená.");
    } catch (err) {
      showStatus("error", failureText("Odstránenie zlyhalo", err));
    } finally {
      setDeletingAt(null);
    }
  }, [exerciseId, frames, generateDescription, showStatus]);

  // new order shown at once, then saved
  const reorderFrames = useCallback(async (reordered: Frame[]) => {
    setFrames(reordered);
    try {
      await api(`/exercise/${exerciseId}/sequence`, { method: "PUT", json: { frame_sequence: reordered.map((f) => f.idx) } });
      showStatus("success", "Poradie uložené.");
    } catch (err) {
      showStatus("error", failureText("Uloženie zlyhalo", err));
    }
  }, [exerciseId, showStatus]);

  // false when name was not saved
  const rename = useCallback(async (name: string) => {
    if (!name.trim()) return false;
    try {
      await updateExercise(exerciseId, { name: name.trim() });
      setExerciseName(name.trim());
      return true;
    } catch (err) {
      showStatus("error", failureText("Premenovanie zlyhalo", err));
      return false;
    }
  }, [exerciseId, showStatus]);

  return {
    // pose name from registry wins over server value
    frames: frames.map((f) => ({ ...f, pose_name: poseFrameMap[f.idx] ?? f.pose_name })),
    poses,
    status,
    showStatus,
    loadingFrames,
    failed,
    running: exerciseRun.running !== null,
    insertingAt,
    deletingAt,
    exerciseName,
    calories,
    caloriesLoading,
    description,
    descLoading,
    reload,
    insertPose,
    deleteFrame,
    reorderFrames,
    rename,
    run: () => exerciseRun.run(exerciseId),
  };
}
