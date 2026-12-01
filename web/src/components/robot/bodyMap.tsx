// grey outline on a transparent background, the same image for both themes
import nao from "@/assets/robot/nao.webp";
import { formatNumber, LEVELS, type Joint } from "@/lib/robot";
import { cn } from "@/lib/utils";

// One dot per place: joints at the same place share it, it shows the hottest of them.
// Positions in the coordinates of the original 1024x1536 drawing, front view,
// so the robot's right side is on the left. LHand and RHand are only in the table.
const PLACES: { joints: string[]; at: [number, number] }[] = [
  { joints: ["HeadYaw", "HeadPitch"], at: [512, 416] },
  { joints: ["RShoulderPitch", "RShoulderRoll"], at: [321, 469] },
  { joints: ["RElbowYaw", "RElbowRoll"], at: [257, 640] },
  { joints: ["RWristYaw"], at: [239, 770] },
  { joints: ["LShoulderPitch", "LShoulderRoll"], at: [703, 469] },
  { joints: ["LElbowYaw", "LElbowRoll"], at: [767, 640] },
  { joints: ["LWristYaw"], at: [785, 770] },
  { joints: ["LHipYawPitch"], at: [512, 770] },
  { joints: ["RHipRoll", "RHipPitch"], at: [413, 840] },
  { joints: ["RKneePitch"], at: [409, 1050] },
  { joints: ["RAnklePitch", "RAnkleRoll"], at: [417, 1230] },
  { joints: ["LHipRoll", "LHipPitch"], at: [611, 840] },
  { joints: ["LKneePitch"], at: [615, 1050] },
  { joints: ["LAnklePitch", "LAnkleRoll"], at: [607, 1230] },
];

// the exported image is this part of the drawing
const CROP = { x: 150, y: 140, width: 724, height: 1255 };

type Props = {
  // sorted hottest first (sortJoints)
  joints: Joint[];
  selected: string[];
  onSelect: (names: string[]) => void;
  // last values of a disconnected robot
  stale: boolean;
};

export function BodyMap({ joints, selected, onSelect, stale }: Props) {
  return (
    <svg
      viewBox={`${CROP.x} ${CROP.y} ${CROP.width} ${CROP.height}`}
      className="h-[30rem] max-h-[70vh] w-auto max-w-full"
      role="img"
      aria-label="Schéma robota NAO s teplotou kĺbov"
    >
      <image href={nao} {...CROP} />
      {PLACES.map(({ joints: names, at: [x, y] }) => {
        const members = joints.filter((joint) => names.includes(joint.name));
        const hottest = members[0];
        const level = stale || !hottest ? "unknown" : hottest.level;
        const isSelected = names.some((name) => selected.includes(name));
        const title = names.map((name) => {
          const joint = members.find((member) => member.name === name);
          const jointLevel = stale || !joint ? "unknown" : joint.level;
          return `${name}: ${formatNumber(joint?.temperature_c ?? null, 1, "°C")}, ${LEVELS[jointLevel].label}`;
        });
        return (
          <g key={names.join("+")} className="cursor-pointer" onClick={() => onSelect(members.map((joint) => joint.name))}>
            {level === "hot" && <circle cx={x} cy={y} r={42} className="animate-pulse fill-destructive/30" />}
            <circle
              cx={x}
              cy={y}
              r={isSelected ? 30 : 23}
              strokeWidth={7}
              className={cn("stroke-card transition-all", LEVELS[level].fill, isSelected && "stroke-foreground")}
            />
            <title>{title.join("\n")}</title>
          </g>
        );
      })}
    </svg>
  );
}
