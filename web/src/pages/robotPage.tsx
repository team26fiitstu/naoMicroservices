import { useEffect, useState } from "react";
import { Battery, Bot, Flame, Volume2, Wifi, Workflow } from "lucide-react";
import { Page } from "@/components/layout/page";
import { BodyMap } from "@/components/robot/bodyMap";
import { JointTable } from "@/components/robot/jointTable";
import { StatCard } from "@/components/robot/statCard";
import { NOT_CONNECTED } from "@/components/robot/robotCards";
import { TemperatureLogPanel } from "@/components/robot/temperatureLogPanel";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/emptyState";
import { LoadingState } from "@/components/ui/loadingState";
import { useRobotOverview } from "@/hooks/useRobotOverview";
import { POLL_MS } from "@/hooks/useRobotTemperatures";
import { HOT_C, LEVELS, WARM_C } from "@/lib/robot";
import { cn } from "@/lib/utils";

const LEGEND = [
  { level: LEVELS.normal, text: `pod ${WARM_C} °C` },
  { level: LEVELS.warm, text: `od ${WARM_C} °C` },
  { level: LEVELS.hot, text: `od ${HOT_C} °C alebo stav NAO > 0` },
  { level: LEVELS.unknown, text: "" },
];

export default function RobotPage() {
  const { connection, joints, stale, cards } = useRobotOverview();
  // one joint picked in the table or all joints of a place picked on the drawing
  const [selected, setSelected] = useState<string[]>([]);

  const hot = stale ? [] : joints.filter((joint) => joint.level === "hot");

  // overheating also visible on the browser tab while the page is in another tab
  const hotCount = hot.length;
  useEffect(() => {
    const previous = document.title;
    // short so it is not cut on narrow tab, app is recognised by favicon
    if (hotCount) document.title = "Prehriaty kĺb!";
    return () => { document.title = previous; };
  }, [hotCount]);

  return (
    <Page
      title="Robot"
      description={`Stav robota NAO, batéria a teplota kĺbov. Teploty sa obnovujú každé ${POLL_MS / 1000} s.`}
    >
      {hot.length > 0 && (
        <Alert variant="destructive" className="border-destructive/50 bg-destructive/10">
          <Flame className="h-4 w-4" />
          <AlertTitle>Prehriaty kĺb: {hot.map((joint) => joint.name).join(", ")}</AlertTitle>
          <AlertDescription>
            Zastavte pohyb a nechajte robota vychladnúť.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-(--layout-gap) sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <StatCard icon={Wifi} label="Pripojenie" {...cards.connection} />
        <StatCard icon={Bot} label="Robot" {...cards.robot} />
        <StatCard icon={Battery} label="Batéria" {...cards.battery} />
        <StatCard icon={Volume2} label="Hlasitosť" {...cards.volume} />
        <StatCard icon={Workflow} label="Práve beží" {...cards.run} />
      </div>

      {/* both columns are stretched to the same height, the log panel fills the left one */}
      <div className="grid grid-cols-1 gap-(--layout-gap) lg:grid-cols-[minmax(0,380px)_1fr]">
        <div className="flex flex-col gap-(--layout-gap)">
          <Card className="items-center gap-4 p-(--layout-gap)">
            <BodyMap joints={joints} selected={selected} onSelect={setSelected} stale={stale} />
            <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {LEGEND.map(({ level, text }) => (
                <span key={level.label} className="inline-flex items-center gap-1.5" title={text || undefined}>
                  <span className={cn("h-2 w-2 rounded-full", level.bg)} />
                  {level.label}
                </span>
              ))}
            </div>
          </Card>
          <TemperatureLogPanel robotConnected={connection === "connected"} />
        </div>

        {joints.length > 0 ? (
          <JointTable joints={joints} selected={selected} onSelect={setSelected} stale={stale} />
        ) : connection === "loading" ? (
          <LoadingState text="Načítavajú sa údaje z robota…" />
        ) : (
          <EmptyState icon={Bot} text={`${NOT_CONNECTED}.`} />
        )}
      </div>
    </Page>
  );
}
