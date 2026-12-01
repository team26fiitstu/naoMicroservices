import { api, API_BASE } from "@/lib/api";

// One joint from naoRobotAPI GET /temperature, every field null when the robot does not report it
// (Choregraphe's virtual robot only reports status)
export type JointSensors = {
  temperature_c: number | null;
  status: number | null;
  position_rad: number | null;
  current_a: number | null;
};

export type TemperatureSnapshot = { timestamp: string; joints: Record<string, JointSensors> };

export type TemperatureLogInfo = {
  log_id: string;
  label: string;
  started_at: string;
  interval_s: number;
  max_duration_s: number;
  samples: number;
};

export type TemperatureLogJoint = {
  joint: string;
  start_c: number | null;
  max_c: number | null;
  rise_c: number | null;
  first_warning_s: number | null;
  position_at_warning_rad: number | null;
  mean_current_a: number | null;
};

export type TemperatureLogSummary = {
  log_id: string;
  label: string;
  active: boolean;
  started_at: string;
  stopped_at: string | null;
  stop_reason: "requested" | "max_duration" | "error" | null;
  duration_s: number;
  samples: number;
  read_errors: number;
  last_error: string | null;
  // hottest first: joints NAO flagged as hot, then by temperature rise
  joints: TemperatureLogJoint[];
};

// list entry, fields other than log_id and active only when the summary file exists
export type TemperatureLogEntry = {
  log_id: string;
  active: boolean;
  label?: string;
  started_at?: string;
  duration_s?: number;
  samples?: number;
  stop_reason?: TemperatureLogSummary["stop_reason"];
};

export const getTemperatures = () => api<TemperatureSnapshot>("/temperature");

export const getActiveLog = () =>
  api<{ active: TemperatureLogInfo | null }>("/temperature/log/active").then((data) => data.active);

export const startTemperatureLog = (label: string) =>
  api<TemperatureLogInfo>("/temperature/log/start", { method: "POST", json: { label, interval_s: 1 } });

export const stopTemperatureLog = () => api<TemperatureLogSummary>("/temperature/log/stop", { method: "POST" });

export const listTemperatureLogs = () =>
  api<{ logs: TemperatureLogEntry[] }>("/temperature/log").then((data) => data.logs);

export const temperatureLogCsvUrl = (logId: string) => `${API_BASE}/temperature/log/${encodeURIComponent(logId)}`;

export const temperatureLogSummaryUrl = (logId: string) =>
  `${API_BASE}/temperature/log/${encodeURIComponent(logId)}/summary`;

// Joint colour thresholds. Red is the stop condition of the robot lab safety handbook:
// NAO reports temperature status > 0, or the joint reaches HOT_C. NAO overheats at about 80 °C.
export const WARM_C = 60;
export const HOT_C = 70;

export type JointLevel = "unknown" | "normal" | "warm" | "hot";

export function jointLevel({ temperature_c, status }: JointSensors): JointLevel {
  if (status !== null && status > 0) return "hot";
  if (temperature_c === null) return "unknown";
  if (temperature_c >= HOT_C) return "hot";
  if (temperature_c >= WARM_C) return "warm";
  return "normal";
}

export const LEVELS: Record<JointLevel, { label: string; text: string; fill: string; bg: string; rank: number }> = {
  hot: { label: "Horúci", text: "text-destructive", fill: "fill-destructive", bg: "bg-destructive", rank: 3 },
  warm: { label: "Teplý", text: "text-warning", fill: "fill-warning", bg: "bg-warning", rank: 2 },
  normal: { label: "V norme", text: "text-success", fill: "fill-success", bg: "bg-success", rank: 1 },
  unknown: { label: "Bez údajov", text: "text-muted-foreground", fill: "fill-muted-foreground", bg: "bg-muted-foreground", rank: 0 },
};

export type Joint = JointSensors & { name: string; level: JointLevel };

// hottest first: level, then temperature, joints without temperature last
export function sortJoints(joints: Record<string, JointSensors>): Joint[] {
  return Object.entries(joints)
    .map(([name, sensors]) => ({ ...sensors, name, level: jointLevel(sensors) }))
    .sort((a, b) =>
      LEVELS[b.level].rank - LEVELS[a.level].rank
      || (b.temperature_c ?? -Infinity) - (a.temperature_c ?? -Infinity)
      || a.name.localeCompare(b.name));
}

export const formatNumber = (value: number | null, digits: number, unit: string) =>
  value === null ? "–" : `${value.toFixed(digits)} ${unit}`;
