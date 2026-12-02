import { useEffect, useState } from "react";
import { Battery, Bot, Flame, Volume2, Wifi, Workflow } from "lucide-react";
import { Page } from "@/components/layout/page";
import { BodyMap } from "@/components/robot/bodyMap";
import { JointTable } from "@/components/robot/jointTable";
import { StatCard, type CardState } from "@/components/robot/statCard";
import { TemperatureLogPanel } from "@/components/robot/temperatureLogPanel";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/emptyState";
import { LoadingState } from "@/components/ui/loadingState";
import { useCurrentRun } from "@/hooks/useCurrentRun";
import { POLL_MS, useRobotTemperatures, type Connection } from "@/hooks/useRobotTemperatures";
import { useRobotStatus, type StatusResult } from "@/hooks/useRobotStatus";
import { stateLabel } from "@/lib/choreography";
import { HOT_C, LEVELS, MIN_BATTERY_PERCENT, sortJoints, WARM_C, type RobotStatus } from "@/lib/robot";
import { cn } from "@/lib/utils";

const LOADING: CardState = { value: "–", hint: "Načítava sa…" };
const NOT_CONNECTED = "Robot nie je pripojený";

const CONNECTION: Record<Connection, CardState> = {
  loading: LOADING,
  connected: { value: "Pripojený", hint: "Robot odpovedá", dot: "bg-success" },
  "robot-unavailable": {
    value: "Nedostupný", hint: NOT_CONNECTED, dot: "bg-destructive",
    details: "NAOqi neodpovedá, skontrolujte NAO_IP a NAO_PORT",
  },
  "service-unavailable": {
    value: "Nedostupný", hint: NOT_CONNECTED, dot: "bg-destructive",
    details: "Služba naoRobotAPI neodpovedá",
  },
};

// card with data of /robot/status: current only while both the temperature polling and the last status
// request reach the robot; otherwise the last known value in grey, or "–" without one
function robotCard(connection: Connection, status: StatusResult, card: CardState | null): CardState {
  if (connection === "loading" || (connection === "connected" && status === "loading")) return LOADING;
  if (connection === "connected" && status === "current") return card ?? { value: "–", hint: "Bez údajov" };
  if (card) return { ...card, hint: "Posledná známa hodnota", muted: true, details: card.details ?? card.hint };
  return connection === "connected"
    ? { value: "–", hint: "Údaje sa nedajú načítať", details: "Požiadavka /robot/status zlyhala" }
    : { value: "–", hint: NOT_CONNECTED };
}

const LEGEND = [
  { level: LEVELS.normal, text: `pod ${WARM_C} °C` },
  { level: LEVELS.warm, text: `od ${WARM_C} °C` },
  { level: LEVELS.hot, text: `od ${HOT_C} °C alebo stav NAO > 0` },
  { level: LEVELS.unknown, text: "" },
];

const formatTime = (iso: string) => new Date(iso).toLocaleTimeString("sk-SK");

// cards from the last status of a connected robot, robotCard greys them while it is not connected
function batteryCard(status: RobotStatus | null): CardState | null {
  if (!status) return null;
  const { charge_percent: charge, charging } = status.battery;
  if (charge === null) return { value: "–", hint: "Robot nehlási stav batérie" };
  const low = charge < MIN_BATTERY_PERCENT;
  return {
    value: `${charge} %`,
    hint: low ? `Pod ${MIN_BATTERY_PERCENT} %, nabite robota` : charging === null ? "Bez údajov o nabíjaní" : charging ? "Nabíja sa" : "Nenabíja sa",
    dot: low ? "bg-destructive" : "bg-success",
  };
}

function robotInfoCard(status: RobotStatus | null): CardState | null {
  if (!status) return null;
  return {
    value: status.name ?? "–",
    hint: status.naoqi_version ? `NAOqi ${status.naoqi_version}` : "Verzia NAOqi nie je známa",
  };
}

function volumeCard(status: RobotStatus | null): CardState | null {
  if (!status) return null;
  const volume = status.volume_percent;
  if (volume === null) return { value: "–", hint: "Robot nehlási hlasitosť" };
  return { value: `${volume} %`, hint: volume === 0 ? "Zvuk je vypnutý" : "Reproduktory robota" };
}

export default function RobotPage() {
  const { connection, snapshot } = useRobotTemperatures();
  const { run, graph } = useCurrentRun();
  const robotStatus = useRobotStatus();
  // one joint picked in the table or all joints of a place picked on the drawing
  const [selected, setSelected] = useState<string[]>([]);

  const stale = connection !== "connected";
  const joints = snapshot ? sortJoints(snapshot.joints) : [];
  const hot = stale ? [] : joints.filter((joint) => joint.level === "hot");

  // overheating also visible on the browser tab while the page is in another tab
  const hotCount = hot.length;
  useEffect(() => {
    const previous = document.title;
    if (hotCount) document.title = `(!) Prehriaty kĺb · ${previous}`;
    return () => { document.title = previous; };
  }, [hotCount]);

  const address = robotStatus.latest && `${robotStatus.latest.address.ip}:${robotStatus.latest.address.port}`;
  const connectionBase = CONNECTION[connection];
  // the address is a technical detail, shown only as a tooltip
  const connectionCard: CardState = {
    ...connectionBase,
    ...(stale && snapshot && connection !== "loading" && { hint: `Posledné údaje z ${formatTime(snapshot.timestamp)}` }),
    ...(address && connection !== "loading" && {
      details: connectionBase.details ? `${connectionBase.details} (${address})` : `Adresa robota ${address}`,
    }),
  };
  const robotInfo = robotCard(connection, robotStatus.result, robotInfoCard(robotStatus.lastConnected));
  const battery = robotCard(connection, robotStatus.result, batteryCard(robotStatus.lastConnected));
  const volume = robotCard(connection, robotStatus.result, volumeCard(robotStatus.lastConnected));
  const runCard: CardState = run === undefined
    ? { value: "–", hint: "Stav nie je známy", details: "Služba translatorapi neodpovedá" }
    : run === null
      ? { value: "Nič", hint: "Žiadna choreografia nebeží" }
      : {
        value: graph?.name ?? "Choreografia",
        hint: `${graph ? stateLabel(graph, run.state_id) : run.state_id}, ${run.status === "waiting" ? "čaká na signál" : "vykonáva sa"}`,
      };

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
        <StatCard icon={Wifi} label="Pripojenie" {...connectionCard} />
        <StatCard icon={Bot} label="Robot" {...robotInfo} />
        <StatCard icon={Battery} label="Batéria" {...battery} />
        <StatCard icon={Volume2} label="Hlasitosť" {...volume} />
        <StatCard icon={Workflow} label="Práve beží" {...runCard} />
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
