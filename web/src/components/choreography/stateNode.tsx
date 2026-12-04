import { Handle, Position, useConnection, type Node, type NodeProps } from "@xyflow/react";
import { Loader2, Mic, PersonStanding } from "lucide-react";
import { EXERCISE_SOURCES } from "@/components/exercise/exerciseSources";
import type { ExerciseSource } from "@/lib/exercises";
import { cn } from "@/lib/utils";

// running on all states during run, run only on current one
type StateNodeData = {
  label: string;
  initial: boolean;
  source?: ExerciseSource;
  pose?: boolean;
  voiceLine?: boolean;
  running: boolean;
  run?: "performing" | "waiting";
};
export type StateFlowNode = Node<StateNodeData, "state">;

// state label with type icon, details in side panel
export function StateNode({ id, data, selected }: NodeProps<StateFlowNode>) {
  const source = data.source && EXERCISE_SOURCES[data.source];
  const connecting = useConnection((c) => c.inProgress);
  // node under pointer while connecting highlighted like selected one
  const dropTarget = useConnection((c) => c.inProgress && c.toNode?.id === id);
  return (
    <div
      className={cn(
        "group relative w-44 rounded-base border px-3 py-2.5 shadow-sm",
        // tints mixed with card color so canvas dots don't show through
        data.run
          ? "border-success bg-[color-mix(in_oklab,var(--success)_12%,var(--card))]"
          : selected || dropTarget
          ? "border-info bg-[color-mix(in_oklab,var(--info)_12%,var(--card))]"
          : data.initial ? "border-foreground bg-[color-mix(in_oklab,var(--foreground)_6%,var(--card))]" : "bg-card",
      )}
    >
      {data.initial && (
        // start arrow drawn like transition edges, dimmed during run like them, head touches border
        <svg width="28" height="10" viewBox="0 0 28 10" className={cn("absolute -left-7 top-1/2 -translate-y-1/2", data.running && "opacity-35")}>
          <line x1="0" y1="5" x2="21" y2="5" className="stroke-muted-foreground" strokeWidth={1} />
          <path d="M21 1.5 L28 5 L21 8.5 z" className="fill-muted-foreground" />
        </svg>
      )}
      <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
        {source && <source.icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label={source.label} />}
        {data.pose && <PersonStanding className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Póza robota" />}
        {data.voiceLine && <Mic className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Hlasová replika" />}
        <span className="truncate">{data.label}</span>
        {data.run === "performing" && <Loader2 className="ml-auto h-3.5 w-3.5 shrink-0 animate-spin text-success" aria-label="Vykonáva sa" />}
      </p>
      {/* edges compute their own ends, whole node is drop target only while connecting so clicks and drags reach node */}
      <Handle
        type="target"
        position={Position.Left}
        isConnectableStart={false}
        className="opacity-0"
        style={{ inset: 0, width: "100%", height: "100%", transform: "none", borderRadius: 0, pointerEvents: connecting ? "all" : "none" }}
      />
      {/* dot to drag new transition from, shown on hover and selection */}
      <Handle
        type="source"
        position={Position.Right}
        isConnectable={!data.running}
        // invisible keeps size, so React Flow still measures handle when run started before page load
        className={cn("opacity-0 transition-opacity group-hover:opacity-100", selected && "opacity-100", data.running && "invisible")}
        style={{ width: 10, height: 10, background: "var(--card)", border: "1.5px solid var(--muted-foreground)" }}
      />
    </div>
  );
}
