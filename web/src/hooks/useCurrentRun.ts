import { useRef, useState } from "react";
import { getChoreography, type Choreography } from "@/lib/choreography";
import { currentRun, type RunSnapshot } from "@/lib/choreographyRun";
import { usePolling } from "@/hooks/usePolling";

const POLL_MS = 2000;

// undefined: translator did not answer yet or is unreachable
type State = { run: RunSnapshot | null | undefined; graph: Choreography | null };

// active choreography run with its graph (for names)
export function useCurrentRun() {
  const [state, setState] = useState<State>({ run: undefined, graph: null });
  // graph loaded once per run, names may be missing when it fails
  const graph = useRef<Choreography | null>(null);

  usePolling(async () => {
    let run: RunSnapshot | null | undefined;
    try {
      run = await currentRun();
      if (run?.choreography_id && graph.current?.id !== run.choreography_id) {
        graph.current = await getChoreography(run.choreography_id).catch(() => null);
      }
    } catch {
      run = undefined;
    }
    setState({ run, graph: run?.choreography_id && graph.current?.id === run.choreography_id ? graph.current : null });
  }, POLL_MS);

  return state;
}
