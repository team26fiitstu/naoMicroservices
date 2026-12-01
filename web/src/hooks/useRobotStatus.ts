import { useState } from "react";
import { getRobotStatus, type RobotStatus } from "@/lib/robot";
import { usePolling } from "@/hooks/usePolling";

// battery and volume change slowly, connection comes from the temperature polling
const POLL_MS = 5000;

type State = {
  // latest answer, also when the robot is unreachable (address is always known)
  latest: RobotStatus | null;
  // last answer with a connected robot, its values stay shown while the robot is away
  lastConnected: RobotStatus | null;
};

// GET /robot/status every POLL_MS
export function useRobotStatus() {
  const [state, setState] = useState<State>({ latest: null, lastConnected: null });

  usePolling(async () => {
    try {
      const status = await getRobotStatus();
      setState((prev) => ({ latest: status, lastConnected: status.connected ? status : prev.lastConnected }));
    } catch {
      // naoRobotAPI unreachable, shown by the temperature polling
    }
  }, POLL_MS);

  return state;
}
