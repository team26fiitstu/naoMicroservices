import { useEffect, useState } from "react";
import { ApiError } from "@/lib/api";
import { getTemperatures, type TemperatureSnapshot } from "@/lib/robot";

export const POLL_MS = 2000;

// loading: first answer not received yet; robot: naoRobotAPI answers but NAOqi is unreachable (503);
// service: naoRobotAPI itself does not answer
export type Connection = "loading" | "connected" | "robot-unavailable" | "service-unavailable";

type State = {
  connection: Connection;
  // last good snapshot, kept while the robot is unavailable
  snapshot: TemperatureSnapshot | null;
  error: string | null;
};

// GET /temperature every POLL_MS, next request only after the previous one ends
export function useRobotTemperatures() {
  const [state, setState] = useState<State>({ connection: "loading", snapshot: null, error: null });

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const poll = async () => {
      try {
        const snapshot = await getTemperatures();
        if (!cancelled) setState({ connection: "connected", snapshot, error: null });
      } catch (err) {
        if (cancelled) return;
        const robotDown = err instanceof ApiError && err.status === 503;
        setState((prev) => ({
          connection: robotDown ? "robot-unavailable" : "service-unavailable",
          snapshot: prev.snapshot,
          error: err instanceof Error ? err.message : String(err),
        }));
      }
      if (!cancelled) timer = setTimeout(poll, POLL_MS);
    };

    poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  return state;
}
