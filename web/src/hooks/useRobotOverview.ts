import { batteryCard, connectionCard, jointsCard, robotCard, robotInfoCard, runCard, volumeCard } from "@/components/robot/robotCards";
import { useCurrentRun } from "@/hooks/useCurrentRun";
import { useRobotStatus } from "@/hooks/useRobotStatus";
import { useRobotTemperatures } from "@/hooks/useRobotTemperatures";
import { sortJoints } from "@/lib/robot";

// robot state from temperature, status and run polling, as stat card contents for robot and home page
export function useRobotOverview() {
  const { connection, snapshot } = useRobotTemperatures();
  const { run, graph } = useCurrentRun();
  const status = useRobotStatus();
  const joints = snapshot ? sortJoints(snapshot.joints) : [];

  return {
    connection,
    // joints of last good snapshot, outdated while robot is not connected
    joints,
    stale: connection !== "connected",
    cards: {
      connection: connectionCard(connection, snapshot, status.latest),
      robot: robotCard(connection, status.result, robotInfoCard(status.lastConnected)),
      battery: robotCard(connection, status.result, batteryCard(status.lastConnected)),
      volume: robotCard(connection, status.result, volumeCard(status.lastConnected)),
      joints: jointsCard(connection, joints),
      run: runCard(run, graph),
    },
  };
}
