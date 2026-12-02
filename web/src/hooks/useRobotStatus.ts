import { useState } from "react";
import { getRobotStatus, type RobotStatus } from "@/lib/robot";
import { usePolling } from "@/hooks/usePolling";

// battery and volume change slowly, connection comes from the temperature polling
const POLL_MS = 5000;

// loading: no answer yet; current: the last request read the robot;
// failed: the last request failed or did not reach the robot, so its values may be outdated
export type StatusResult = "loading" | "current" | "failed";

type State = {
  // latest answer, also when the robot is unreachable (address is always known)
  latest: RobotStatus | null;
  // last answer with a connected robot, its values stay shown while the robot is away
  lastConnected: RobotStatus | null;
  result: StatusResult;
};

// GET /robot/status every POLL_MS
export function useRobotStatus() {
  const [state, setState] = useState<State>({ latest: null, lastConnected: null, result: "loading" });

  usePolling(async () => {
    try {
      const status = await getRobotStatus();
      setState((prev) => ({
        latest: status,
        lastConnected: status.connected ? status : prev.lastConnected,
        result: status.connected ? "current" : "failed",
      }));
    } catch {
      setState((prev) => ({ ...prev, result: "failed" }));
    }
  }, POLL_MS);

  return state;
}
