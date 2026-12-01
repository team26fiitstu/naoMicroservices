import { useEffect, useState } from "react";
import { Circle, Download, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirmDialog";
import { DeleteButton } from "@/components/ui/deleteButton";
import { Input } from "@/components/ui/input";
import { StatusAlert } from "@/components/ui/statusAlert";
import { useTemperatureLog } from "@/hooks/useTemperatureLog";
import { formatDateTime } from "@/lib/date";
import { temperatureLogCsvUrl, temperatureLogSummaryUrl, type TemperatureLogEntry, type TemperatureLogInfo } from "@/lib/robot";

// label is part of the log_id, limit of naoRobotAPI
const MAX_LABEL_LENGTH = 64;

const formatDuration = (seconds: number) => {
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  return minutes ? `${minutes} min ${total % 60} s` : `${total} s`;
};

type Props = { robotConnected: boolean };

export function TemperatureLogPanel({ robotConnected }: Props) {
  const { active, logs, busy, deleting, status, start, stop, remove } = useTemperatureLog();
  const [label, setLabel] = useState("");
  const [toDelete, setToDelete] = useState<TemperatureLogEntry | null>(null);
  const trimmed = label.trim();
  // running log is shown above the list
  const saved = logs.filter((log) => !log.active);

  return (
    <Card className="gap-4 p-(--layout-gap) lg:flex-1">
      <div>
        <p className="text-sm font-medium text-foreground">Záznam teplôt</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Každú sekundu zapisuje teplotu, stav, polohu a prúd všetkých kĺbov. Spustite ho pred cvičením
          a po ňom ho zastavte, súbor CSV a súhrn priložte k úlohe v Jire.
        </p>
      </div>

      {active ? (
        <ActiveLog info={active} busy={busy} onStop={stop} />
      ) : (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (trimmed) start(trimmed);
          }}
        >
          <Input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            maxLength={MAX_LABEL_LENGTH}
            placeholder="Scenár, napr. arms-up-hold"
            aria-label="Názov záznamu"
            disabled={active === undefined}
          />
          <Button type="submit" size="sm" variant="outline" className="h-9" disabled={busy || !trimmed || !robotConnected}>
            <Circle className="h-3.5 w-3.5 fill-destructive text-destructive" />
            Spustiť
          </Button>
        </form>
      )}

      <StatusAlert status={status} />

      {saved.length > 0 && (
        <div className="flex flex-col gap-1 lg:flex-1">
          <p className="text-xs font-medium text-muted-foreground">Uložené záznamy</p>
          {/* narrow screens: 5 rows; wide screens: the list fills the panel down to the bottom of the
              joint table and is absolute, so its rows do not make the panel taller than the table */}
          <div className="relative lg:min-h-28 lg:flex-1">
            <ul className="max-h-70 divide-y overflow-y-auto text-xs lg:absolute lg:inset-0 lg:max-h-none">
              {saved.map((log) => (
                <li key={log.log_id} className="flex h-14 items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-foreground" title={log.log_id}>{log.label ?? log.log_id}</p>
                    <p className="text-muted-foreground">
                      {/* no summary when naoRobotAPI restarted during the log */}
                      {log.started_at ? `${formatDateTime(log.started_at)}, ${formatDuration(log.duration_s ?? 0)}` : "Bez súhrnu"}
                    </p>
                  </div>
                  <LogLinks logId={log.log_id} withSummary={Boolean(log.started_at)} />
                  <DeleteButton label="Odstrániť záznam" deleting={deleting === log.log_id} onClick={() => setToDelete(log)} />
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => { if (!open) setToDelete(null); }}
        title="Odstrániť záznam teplôt?"
        description={`Záznam „${toDelete?.label ?? toDelete?.log_id}“ sa natrvalo odstráni zo servera spolu so súborom CSV a súhrnom. Ak ho potrebujete pre Jiru, najprv si ho stiahnite.`}
        confirmLabel="Odstrániť"
        onConfirm={() => { if (toDelete) remove(toDelete.log_id); }}
      />
    </Card>
  );
}

function ActiveLog({ info, busy, onStop }: { info: TemperatureLogInfo; busy: boolean; onStop: () => void }) {
  // elapsed time counted locally between polls
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const elapsed = (now - new Date(info.started_at).getTime()) / 1000;

  return (
    <div className="flex items-center gap-3">
      <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-destructive" />
      <div className="min-w-0 flex-1 text-xs">
        <p className="truncate font-medium text-foreground" title={info.log_id}>{info.label}</p>
        <p className="text-muted-foreground tabular-nums">
          {formatDuration(elapsed)} z {formatDuration(info.max_duration_s)}, potom sa zastaví sám
        </p>
      </div>
      <Button size="sm" variant="destructive" onClick={onStop} disabled={busy}>
        <Square className="h-3.5 w-3.5" />
        Zastaviť
      </Button>
    </div>
  );
}

function LogLinks({ logId, withSummary }: { logId: string; withSummary: boolean }) {
  return (
    <div className="flex shrink-0 gap-1">
      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" asChild>
        <a href={temperatureLogCsvUrl(logId)} download={`${logId}.csv`}>
          <Download className="h-3.5 w-3.5" />
          CSV
        </a>
      </Button>
      {withSummary && (
        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" asChild>
          <a href={temperatureLogSummaryUrl(logId)} download={`${logId}.summary.json`}>
            <Download className="h-3.5 w-3.5" />
            Súhrn
          </a>
        </Button>
      )}
    </div>
  );
}
