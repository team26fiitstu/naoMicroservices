import { useEffect, useState } from "react";
import { getChoreography, type Choreography } from "@/lib/choreography";
import { currentRun, type RunSnapshot } from "@/lib/choreographyRun";
import { POLL_MS } from "@/hooks/useRobotTemperatures";

// undefined: translator did not answer yet or is unreachable
type State = { run: RunSnapshot | null | undefined; graph: Choreography | null };

// active choreography run with its graph (for names), polled like the robot sensors
export function useCurrentRun() {
  const [state, setState] = useState<State>({ run: undefined, graph: null });

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let graph: Choreography | null = null;

    const poll = async () => {
      let run: RunSnapshot | null | undefined;
      try {
        run = await currentRun();
        // graph loaded once per run, names may be missing when it fails
        if (run && graph?.id !== run.choreography_id) {
          graph = await getChoreography(run.choreography_id).catch(() => null);
        }
      } catch {
        run = undefined;
      }
      if (cancelled) return;
      setState({ run, graph: run && graph?.id === run.choreography_id ? graph : null });
      timer = setTimeout(poll, POLL_MS);
    };

    poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  return state;
}
