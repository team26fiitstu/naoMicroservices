import naoLight from "@/assets/robot/nao-light.webp";
import naoDark from "@/assets/robot/nao-dark.webp";
import { useDarkTheme } from "@/hooks/useDarkTheme";
import { formatNumber, LEVELS, type Joint } from "@/lib/robot";
import { cn } from "@/lib/utils";

// Dot positions in the coordinates of the original 1024x1536 drawing, front view,
// so the robot's right side is on the left. LHand and RHand are only in the table.
const JOINT_LAYOUT: Record<string, [number, number]> = {
  HeadYaw: [512, 406], HeadPitch: [512, 426],
  RShoulderPitch: [329, 452], RShoulderRoll: [313, 486], RElbowYaw: [261, 620], RElbowRoll: [253, 660], RWristYaw: [239, 770],
  LShoulderPitch: [695, 452], LShoulderRoll: [711, 486], LElbowYaw: [763, 620], LElbowRoll: [771, 660], LWristYaw: [785, 770],
  LHipYawPitch: [512, 770],
  RHipRoll: [413, 820], RHipPitch: [413, 860], RKneePitch: [409, 1050], RAnklePitch: [417, 1210], RAnkleRoll: [417, 1250],
  LHipRoll: [611, 820], LHipPitch: [611, 860], LKneePitch: [615, 1050], LAnklePitch: [607, 1210], LAnkleRoll: [607, 1250],
};

// the exported images are this part of the drawing
const CROP = { x: 150, y: 140, width: 724, height: 1255 };

type Props = {
  joints: Joint[];
  selected: string | null;
  onSelect: (name: string) => void;
  // last values of a disconnected robot
  stale: boolean;
};

export function BodyMap({ joints, selected, onSelect, stale }: Props) {
  const { dark } = useDarkTheme();
  const byName = new Map(joints.map((joint) => [joint.name, joint]));

  return (
    <svg
      viewBox={`${CROP.x} ${CROP.y} ${CROP.width} ${CROP.height}`}
      className="h-[30rem] max-h-[70vh] w-auto max-w-full"
      role="img"
      aria-label="Schéma robota NAO s teplotou kĺbov"
    >
      <image href={dark ? naoDark : naoLight} {...CROP} />
      {Object.entries(JOINT_LAYOUT).map(([name, [x, y]]) => {
        const joint = byName.get(name);
        const level = stale || !joint ? "unknown" : joint.level;
        const isSelected = selected === name;
        return (
          <g key={name} className="cursor-pointer" onClick={() => onSelect(name)}>
            {level === "hot" && <circle cx={x} cy={y} r={42} className="animate-pulse fill-destructive/30" />}
            <circle
              cx={x}
              cy={y}
              r={isSelected ? 30 : 23}
              strokeWidth={7}
              className={cn("stroke-card transition-all", LEVELS[level].fill, isSelected && "stroke-foreground")}
            />
            <title>{`${name}: ${formatNumber(joint?.temperature_c ?? null, 1, "°C")}, ${LEVELS[level].label}`}</title>
          </g>
        );
      })}
    </svg>
  );
}
