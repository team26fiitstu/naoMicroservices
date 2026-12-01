import type { LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export type CardState = {
  value: string;
  // one short line, always shown so that all cards have the same height
  hint: string;
  // bg-* colour class
  dot?: string;
  // last known value of a disconnected robot, shown in grey
  muted?: boolean;
  // technical details, shown as a tooltip
  details?: string;
};

type Props = CardState & { icon: LucideIcon; label: string };

// small card with one value of the robot state
export function StatCard({ icon: Icon, label, value, hint, dot, muted, details }: Props) {
  return (
    <Card className="min-w-0 gap-1 p-(--layout-gap)" title={details ?? hint}>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </p>
      <p className={cn("flex items-center gap-2 text-base font-semibold", muted ? "text-muted-foreground" : "text-foreground")}>
        {dot && <span className={cn("h-2 w-2 shrink-0 rounded-full", muted ? "bg-muted-foreground" : dot)} />}
        <span className="truncate">{value}</span>
      </p>
      <p className="truncate text-xs text-muted-foreground">{hint}</p>
    </Card>
  );
}
