import type { CardState } from "@/components/robot/statCard";
import type { Connection } from "@/hooks/useRobotTemperatures";
import type { StatusResult } from "@/hooks/useRobotStatus";
import { stateLabel, type Choreography } from "@/lib/choreography";
import type { RunSnapshot } from "@/lib/choreographyRun";
import { exerciseDisplayName } from "@/lib/exerciseName";
import { pluralSk } from "@/lib/plural";
import { formatNumber, MIN_BATTERY_PERCENT, type Joint, type RobotStatus, type TemperatureSnapshot } from "@/lib/robot";

// card contents of robot state, shared by robot page and home page

export const LOADING: CardState = { value: "–", hint: "Načítava sa…" };
export const NOT_CONNECTED = "Robot nie je pripojený";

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

const formatTime = (iso: string) => new Date(iso).toLocaleTimeString("sk-SK");

// the address is a technical detail, shown only as a tooltip
export function connectionCard(connection: Connection, snapshot: TemperatureSnapshot | null, status: RobotStatus | null): CardState {
  const base = CONNECTION[connection];
  const address = status && `${status.address.ip}:${status.address.port}`;
  return {
    ...base,
    ...(connection !== "connected" && snapshot && connection !== "loading" && { hint: `Posledné údaje z ${formatTime(snapshot.timestamp)}` }),
    ...(address && connection !== "loading" && {
      details: base.details ? `${base.details} (${address})` : `Adresa robota ${address}`,
    }),
  };
}

// card with data of /robot/status: current only while both the temperature polling and the last status
// request reach the robot; otherwise the last known value in grey, or "–" without one
export function robotCard(connection: Connection, status: StatusResult, card: CardState | null): CardState {
  if (connection === "loading" || (connection === "connected" && status === "loading")) return LOADING;
  if (connection === "connected" && status === "current") return card ?? { value: "–", hint: "Bez údajov" };
  if (card) return { ...card, hint: "Posledná známa hodnota", muted: true, details: card.details ?? card.hint };
  return connection === "connected"
    ? { value: "–", hint: "Údaje sa nedajú načítať", details: "Požiadavka /robot/status zlyhala" }
    : { value: "–", hint: NOT_CONNECTED };
}

// cards from the last status of a connected robot, robotCard greys them while it is not connected
export function batteryCard(status: RobotStatus | null): CardState | null {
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

export function robotInfoCard(status: RobotStatus | null): CardState | null {
  if (!status) return null;
  return {
    value: status.name ?? "–",
    hint: status.naoqi_version ? `NAOqi ${status.naoqi_version}` : "Verzia NAOqi nie je známa",
  };
}

export function volumeCard(status: RobotStatus | null): CardState | null {
  if (!status) return null;
  const volume = status.volume_percent;
  if (volume === null) return { value: "–", hint: "Robot nehlási hlasitosť" };
  return { value: `${volume} %`, hint: volume === 0 ? "Zvuk je vypnutý" : "Reproduktory robota" };
}

// undefined run: translator does not answer
export function runCard(run: RunSnapshot | null | undefined, graph: Choreography | null): CardState {
  if (run === undefined) return { value: "–", hint: "Stav nie je známy", details: "Služba translatorapi neodpovedá" };
  if (run === null) return { value: "Nič", hint: "Žiadna choreografia nebeží" };
  if (run.run_type === "exercise") {
    const hint = run.status === "stopped" ? "zastavuje sa" : run.status === "completed" ? "dokončené" : "vykonáva sa";
    return { value: exerciseDisplayName(run.exercise_name), hint };
  }
  return {
    value: graph?.name ?? "Choreografia",
    hint: `${graph ? stateLabel(graph, run.state_id) : run.state_id}, ${run.status === "waiting" ? "čaká na signál" : "vykonáva sa"}`,
  };
}

// joints sorted hottest first: hot ones named, else hottest temperature
export function jointsCard(connection: Connection, joints: Joint[]): CardState {
  if (connection === "loading") return LOADING;
  if (connection !== "connected") return { value: "–", hint: NOT_CONNECTED };
  const hottest = joints.find((joint) => joint.temperature_c !== null);
  if (!hottest) return { value: "–", hint: "Robot nehlási teploty" };
  const hot = joints.filter((joint) => joint.level === "hot");
  const warm = joints.filter((joint) => joint.level === "warm");
  const top = `Najteplejší ${hottest.name}, ${formatNumber(hottest.temperature_c, 0, "°C")}`;
  if (hot.length) {
    return { value: `${hot.length} ${pluralSk(hot.length, "horúci", "horúce", "horúcich")}`, hint: hot.map((joint) => joint.name).join(", "), dot: "bg-destructive" };
  }
  if (warm.length) return { value: `${warm.length} ${pluralSk(warm.length, "teplý", "teplé", "teplých")}`, hint: top, dot: "bg-warning" };
  return { value: "V norme", hint: top, dot: "bg-success" };
}
