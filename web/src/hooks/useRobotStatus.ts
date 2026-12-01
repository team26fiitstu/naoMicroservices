import { useEffect, useState } from "react";
import { getRobotStatus, type RobotStatus } from "@/lib/robot";

// battery and volume change slowly, connection comes from the temperature polling
const STATUS_POLL_MS = 5000;

type State = {
  // latest answer, also when the robot is unreachable (address is always known)
  latest: RobotStatus | null;
  // last answer with a connected robot, its values stay shown while the robot is away
  lastConnected: RobotStatus | null;
};

// GET /robot/status every STATUS_POLL_MS, next request only after the previous one ends
export function useRobotStatus() {
  const [state, setState] = useState<State>({ latest: null, lastConnected: null });

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const poll = async () => {
      try {
        const status = await getRobotStatus();
        if (!cancelled) {
          setState((prev) => ({ latest: status, lastConnected: status.connected ? status : prev.lastConnected }));
        }
      } catch {
        // naoRobotAPI unreachable, shown by the temperature polling
      }
      if (!cancelled) timer = setTimeout(poll, STATUS_POLL_MS);
    };

    poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  return state;
}
