import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { conflictText, failureText } from "@/lib/errors";
import {
  deleteTemperatureLog, getActiveLog, listTemperatureLogs, startTemperatureLog, stopTemperatureLog,
  type TemperatureLogEntry, type TemperatureLogInfo,
} from "@/lib/robot";
import { usePolling } from "@/hooks/usePolling";
import { useStatus } from "@/hooks/useStatus";

const POLL_MS = 2000;

// Temperature log of naoRobotAPI. The running log is polled, so a log started with curl
// or in another tab shows here too, and a log stopped by its time limit disappears.
export function useTemperatureLog() {
  // undefined until naoRobotAPI answers
  const [active, setActive] = useState<TemperatureLogInfo | null | undefined>(undefined);
  const [logs, setLogs] = useState<TemperatureLogEntry[]>([]);
  const [busy, setBusy] = useState(false);
  // log_id being deleted
  const [deleting, setDeleting] = useState<string | null>(null);
  const { status, show } = useStatus(6000);
  // bumped by start and stop, poll answers started before them are outdated
  const version = useRef(0);
  // the last list request failed, the next poll loads the list again
  const listFailed = useRef(false);

  const refreshLogs = useCallback(async () => {
    try {
      setLogs(await listTemperatureLogs());
      listFailed.current = false;
    } catch {
      // list stays as it was until a later request succeeds
      listFailed.current = true;
    }
  }, []);

  usePolling(async () => {
    const started = version.current;
    try {
      const info = await getActiveLog();
      if (started === version.current) setActive(info);
    } catch {
      // naoRobotAPI unreachable, keep the last known state
    }
    if (listFailed.current) await refreshLogs();
  }, POLL_MS);

  // list refreshed whenever a log starts or ends, also when it ended elsewhere
  const activeId = active?.log_id ?? null;
  useEffect(() => {
    refreshLogs();
  }, [activeId, refreshLogs]);

  const start = async (label: string) => {
    version.current += 1;
    setBusy(true);
    try {
      setActive(await startTemperatureLog(label));
      show("success", "Záznam teplôt beží.");
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setActive((err.body as { active?: TemperatureLogInfo }).active ?? null);
        show("info", "Záznam teplôt už beží, môžete ho zastaviť.");
      } else if (err instanceof ApiError && err.status === 503) {
        show("error", "Záznam sa nespustil, robot je nedostupný.");
      } else {
        show("error", failureText("Spustenie záznamu zlyhalo", err));
      }
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    version.current += 1;
    setBusy(true);
    try {
      await stopTemperatureLog();
      setActive(null);
      show("success", "Záznam teplôt je uložený.");
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setActive(null);
        show("info", "Žiadny záznam teplôt nebeží.");
      } else {
        show("error", failureText("Zastavenie záznamu zlyhalo", err));
      }
    } finally {
      setBusy(false);
      refreshLogs();
    }
  };

  const remove = async (logId: string) => {
    setDeleting(logId);
    try {
      await deleteTemperatureLog(logId);
      setLogs((list) => list.filter((log) => log.log_id !== logId));
      show("success", "Záznam teplôt je odstránený.");
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setLogs((list) => list.filter((log) => log.log_id !== logId));
        show("info", "Záznam už neexistuje.");
      } else {
        show("error", conflictText("Odstránenie zlyhalo", err, "Bežiaci záznam sa nedá odstrániť, najprv ho zastavte."));
      }
    } finally {
      setDeleting(null);
    }
  };

  return { active, logs, busy, deleting, status, start, stop, remove };
}
