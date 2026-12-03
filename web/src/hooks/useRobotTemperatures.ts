import { useState } from "react";
import { ApiError } from "@/lib/api";
import { getTemperatures, type TemperatureSnapshot } from "@/lib/robot";
import { usePolling } from "@/hooks/usePolling";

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

// GET /temperature every POLL_MS
export function useRobotTemperatures() {
  const [state, setState] = useState<State>({ connection: "loading", snapshot: null, error: null });

  usePolling(async () => {
    try {
      const snapshot = await getTemperatures();
      setState({ connection: "connected", snapshot, error: null });
    } catch (err) {
      const robotDown = err instanceof ApiError && err.status === 503;
      setState((prev) => ({
        connection: robotDown ? "robot-unavailable" : "service-unavailable",
        snapshot: prev.snapshot,
        error: err instanceof Error ? err.message : String(err),
      }));
    }
  }, POLL_MS);

  return state;
}
