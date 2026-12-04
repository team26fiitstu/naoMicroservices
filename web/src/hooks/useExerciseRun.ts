import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { conflictText, failureText, robotCommandFailureText } from "@/lib/errors";
import { runExercise } from "@/lib/exercises";
import { currentRun, getRun, runErrorText, stopRun, type RunSnapshot } from "@/lib/choreographyRun";
import type { StatusType } from "@/hooks/useStatus";

const POLL_MS = 1000;

// Single-exercise playback uses the same run lifecycle and stop endpoint as choreographies.
export function useExerciseRun(showStatus: (type: StatusType, text: string) => void, exerciseId?: string) {
  const [running, setRunning] = useState<string | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const busy = useRef(false);

  const apply = useCallback((snapshot: RunSnapshot) => {
    if (snapshot.status === "completed" || (snapshot.status === "stopped" && snapshot.finished)) {
      if (snapshot.status === "completed") showStatus("success", "Cvičenie dokončené.");
      else if (snapshot.error) showStatus("error", `Cvičenie zastavené. ${runErrorText(snapshot.error)}`);
      else showStatus("success", "Cvičenie zastavené.");
      setRunning(null);
      setRunId(null);
      setStopping(false);
      return;
    }
    if (snapshot.status === "stopped") setStopping(true);
    setRunning(snapshot.exercise_id);
    setRunId(snapshot.run_id);
  }, [showStatus]);

  useEffect(() => {
    currentRun()
      .then((snapshot) => {
        if (snapshot?.exercise_id && (!exerciseId || snapshot.exercise_id === exerciseId)) apply(snapshot);
      })
      .catch(() => {/* active run state is not available */});
  }, [apply, exerciseId]);

  useEffect(() => {
    if (!runId) return;
    const timer = setInterval(() => {
      getRun(runId)
        .then(apply)
        .catch((err) => {
          if (err instanceof ApiError && err.status === 404) {
            setRunning(null);
            setRunId(null);
            setStopping(false);
            showStatus("error", "Cvičenie sa už nespúšťa.");
          } else {
            showStatus("error", failureText("Načítanie stavu cvičenia zlyhalo", err));
          }
        });
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [apply, runId, showStatus]);

  const run = async (id: string) => {
    if (busy.current) return;
    busy.current = true;
    setRunning(id);
    try {
      apply(await runExercise(id));
    } catch (err) {
      showStatus("error", robotCommandFailureText("Spustenie zlyhalo", err));
      setRunning(null);
      setRunId(null);
    } finally {
      busy.current = false;
    }
  };

  const stop = async () => {
    if (!runId || busy.current) return;
    busy.current = true;
    setStopping(true);
    try {
      apply(await stopRun(runId));
    } catch (err) {
      showStatus("error", conflictText("Zastavenie zlyhalo", err, "Cvičenie už nie je aktívne."));
      setStopping(false);
    } finally {
      busy.current = false;
    }
  };

  return { running, runId, stopping, run, stop };
}
