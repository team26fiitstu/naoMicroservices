import { useEffect, useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatNumber, LEVELS, type Joint } from "@/lib/robot";
import { cn } from "@/lib/utils";

// position and current columns and the temperature bar are hidden on lg,
// where the table shares the width with the drawing
const DETAIL_CELL = "hidden px-3 py-2 sm:table-cell lg:hidden xl:table-cell";

// temperature bar from 25 °C (empty) to 85 °C (full)
const barWidth = (temperature: number) => `${Math.max(4, Math.min(100, ((temperature - 25) / 60) * 100))}%`;

type Props = {
  joints: Joint[];
  selected: string[];
  onSelect: (names: string[]) => void;
  stale: boolean;
};

export function JointTable({ joints, selected, onSelect, stale }: Props) {
  const rows = useRef(new Map<string, HTMLTableRowElement>());

  // the hottest of the joints picked on the drawing is scrolled into view
  useEffect(() => {
    if (selected.length) rows.current.get(selected[0])?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selected]);

  return (
    <Card className={cn("gap-0 overflow-x-auto px-0 py-(--layout-gap)", stale && "opacity-50")}>
      <table className="w-full whitespace-nowrap text-sm">
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th className="px-(--layout-gap) pb-2 font-medium">Kĺb</th>
            <th className="px-3 pb-2 font-medium">Teplota</th>
            <th className="px-3 pb-2 font-medium" title="Stav teploty hlásený robotom NAO, 0 je v poriadku">Stav NAO</th>
            <th className={cn(DETAIL_CELL, "pt-0 font-medium")}>Poloha</th>
            <th className={cn(DETAIL_CELL, "pt-0 font-medium")}>Prúd</th>
            <th className="px-(--layout-gap) pb-2 text-right font-medium">Stav</th>
          </tr>
        </thead>
        <tbody>
          {joints.map((joint) => {
            const level = LEVELS[stale ? "unknown" : joint.level];
            return (
              <tr
                key={joint.name}
                ref={(row) => { if (row) rows.current.set(joint.name, row); else rows.current.delete(joint.name); }}
                onClick={() => onSelect([joint.name])}
                className={cn(
                  "cursor-pointer border-t tabular-nums transition-colors hover:bg-muted/50",
                  !stale && joint.level === "hot" && "bg-destructive/10 hover:bg-destructive/15",
                  selected.includes(joint.name) && "bg-muted",
                )}
              >
                <td className="px-(--layout-gap) py-2 font-medium">{joint.name}</td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-3">
                    <span className="w-16 whitespace-nowrap">{formatNumber(joint.temperature_c, 1, "°C")}</span>
                    <div className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-muted md:block lg:hidden xl:block">
                      {joint.temperature_c !== null && (
                        <div className={cn("h-full rounded-full", level.bg)} style={{ width: barWidth(joint.temperature_c) }} />
                      )}
                    </div>
                  </div>
                </td>
                <td className={cn("px-3 py-2", (joint.status ?? 0) > 0 ? "font-semibold text-destructive" : "text-muted-foreground")}>
                  {joint.status ?? "–"}
                </td>
                <td className={cn(DETAIL_CELL, "text-muted-foreground")}>{formatNumber(joint.position_rad, 2, "rad")}</td>
                <td className={cn(DETAIL_CELL, "text-muted-foreground")}>{formatNumber(joint.current_a, 2, "A")}</td>
                <td className="px-(--layout-gap) py-2 text-right">
                  <Badge variant="outline" className={cn("font-normal", level.text)}>{level.label}</Badge>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}
