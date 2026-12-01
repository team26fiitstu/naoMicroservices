import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { House, Loader2 } from "lucide-react";
import { EXERCISE_SOURCES } from "@/components/exercise/exerciseSources";
import type { ExerciseSource } from "@/lib/exercises";
import { cn } from "@/lib/utils";

type StateNodeData = { label: string; initial: boolean; source?: ExerciseSource; run?: "performing" | "waiting" };
export type StateFlowNode = Node<StateNodeData, "state">;

// state label with type icon, details in side panel
export function StateNode({ data, selected, isConnectable }: NodeProps<StateFlowNode>) {
  const source = data.source && EXERCISE_SOURCES[data.source];
  return (
    <div
      className={cn(
        "relative w-44 rounded-base border px-3 py-2.5 shadow-sm",
        // tints mixed with card color so canvas dots don't show through
        data.run
          ? "border-success bg-[color-mix(in_oklab,var(--success)_12%,var(--card))]"
          : selected
          ? "border-info bg-[color-mix(in_oklab,var(--info)_12%,var(--card))]"
          : data.initial ? "border-foreground bg-[color-mix(in_oklab,var(--foreground)_6%,var(--card))]" : "bg-card",
      )}
    >
      <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
        {source && <source.icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label={source.label} />}
        <span className="min-w-0 flex-1 truncate">{data.label}</span>
        {data.initial && (
          <span
            role="img"
            aria-label="Počiatočný stav"
            title="Počiatočný stav"
            className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-info/10 text-info"
          >
            <House className="size-3.5" aria-hidden="true" />
          </span>
        )}
        {data.run === "performing" && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-success" aria-label="Vykonáva sa" />}
      </p>
      <Handle type="target" position={Position.Left} isConnectableStart={false} isConnectable={isConnectable} className="size-3! -left-0.5! border-2! border-foreground/70! bg-transparent!" />
      <Handle type="source" position={Position.Right} isConnectableEnd={false} isConnectable={isConnectable} className="size-3! -right-0.5! border-2! border-foreground/70! bg-transparent!" />
    </div>
  );
}
