import type { LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type Props = { icon: LucideIcon; label: string; value: string; hint?: string; dot?: string };

// small card with one value of the robot state, dot is a bg-* colour class
export function StatCard({ icon: Icon, label, value, hint, dot }: Props) {
  return (
    <Card className="min-w-0 gap-1 p-(--layout-gap)">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </p>
      <p className="flex items-center gap-2 text-base font-semibold text-foreground">
        {dot && <span className={cn("h-2 w-2 shrink-0 rounded-full", dot)} />}
        <span className="truncate">{value}</span>
      </p>
      <p className="truncate text-xs text-muted-foreground" title={hint}>{hint || " "}</p>
    </Card>
  );
}
