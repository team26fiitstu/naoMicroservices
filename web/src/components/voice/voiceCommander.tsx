import { useState, useCallback } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, CheckCircle2, XCircle, Clock, Play } from "lucide-react";
import { MicButton } from "@/components/voice/micButton";
import { POSE_LABELS, poseLabel, findPoses } from "@/lib/poses";
import { pluralSk } from "@/lib/plural";
import { api } from "@/lib/api";
import { robotCommandFailureText } from "@/lib/errors";
import { useSpeechRecognition, SPEECH_UNSUPPORTED } from "@/hooks/useSpeechRecognition";
import { TranscriptBlock } from "@/components/voice/transcriptBlock";
import { interpretVoiceCommands } from "@/lib/llm";

type QueueItem = {
  id: string;
  command: string;
  status: "pending" | "running" | "done" | "error";
  error?: string;
};

export function VoiceCommander({ onAiAvailable }: { onAiAvailable: (available: boolean) => void }) {
  const [detected, setDetected] = useState<string[]>([]);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isInterpreting, setIsInterpreting] = useState(false);

  const interpret = async (text: string) => {
    if (!text) return;
    setIsInterpreting(true);
    try {
      const { commands } = await interpretVoiceCommands(text);
      onAiAvailable(true);
      setDetected(commands.length ? commands : findPoses(text));
    } catch {
      setDetected(findPoses(text));
      onAiAvailable(false);
    } finally {
      setIsInterpreting(false);
    }
  };

  const { listening, transcript, start, stop: stopListening, reset } = useSpeechRecognition(interpret);

  const startListening = () => {
    setDetected([]);
    if (!start()) alert(SPEECH_UNSUPPORTED);
  };

  const clearResult = () => {
    reset();
    setDetected([]);
  };

  const executeQueue = useCallback(async (commands: string[]) => {
    if (!commands.length) return;

    const items: QueueItem[] = commands.map((cmd) => ({
      id: `${cmd}-${Date.now()}-${Math.random()}`,
      command: cmd,
      status: "pending",
    }));

    setQueue(items);
    setIsProcessing(true);

    for (let i = 0; i < items.length; i++) {
      setQueue((prev) =>
        prev.map((item, idx) => (idx === i ? { ...item, status: "running" } : item))
      );

      try {
        await api("/command", { method: "POST", json: { command: items[i].command } });

        setQueue((prev) =>
          prev.map((item, idx) => (idx === i ? { ...item, status: "done" } : item))
        );
      } catch (err) {
        setQueue((prev) =>
          prev.map((item, idx) =>
            idx === i
              ? { ...item, status: "error", error: robotCommandFailureText("Vykonanie príkazu zlyhalo", err) }
              : item
          )
        );
      }
    }

    setIsProcessing(false);
  }, []);

  return (
    <Card className="gap-(--layout-gap) overflow-hidden p-(--layout-gap) shadow-lg">
      <div className="flex flex-col items-center gap-4 py-2">
        <MicButton listening={listening} onClick={listening ? stopListening : startListening} disabled={isProcessing} />

        <p className="text-xs text-muted-foreground">
          {listening ? "Počúvam… klepnite pre zastavenie" : "Klepnite pre hovorenie"}
        </p>
      </div>

      {transcript && (
        <TranscriptBlock
          transcript={transcript}
          pending={isInterpreting}
          error={!listening && detected.length === 0 ? "Nerozpoznala sa žiadna póza." : undefined}
          result={detected.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {detected.map((cmd, i) => (
                <Badge key={i} variant="outline" className="gap-1 py-1 px-2.5 text-xs font-normal">
                  <span className="text-muted-foreground tabular-nums">{i + 1}.</span>
                  {poseLabel(cmd)}
                </Badge>
              ))}
            </div>
          )}
          actions={!listening && !isInterpreting && (
            detected.length > 0 ? (
              <>
                <Button size="sm" onClick={() => executeQueue(detected)} disabled={isProcessing}>
                  {isProcessing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                  {isProcessing ? "Vykonávanie…" : `Vykonať ${detected.length} ${pluralSk(detected.length, "príkaz", "príkazy", "príkazov")}`}
                </Button>
                <Button size="sm" variant="outline" onClick={clearResult} disabled={isProcessing}>Zrušiť</Button>
              </>
            ) : (
              <Button size="sm" variant="outline" onClick={clearResult}>Skúsiť znova</Button>
            )
          )}
        />
      )}

      {queue.length > 0 && (
        <div>
          <p className="text-xs font-medium text-muted-foreground mb-2">Priebeh</p>
          <div className="flex flex-col gap-1.5">
            {queue.map((item) => (
              <div
                key={item.id}
                className={[
                  "flex items-center gap-3 rounded-base px-3 py-2 text-sm transition-colors duration-200 border",
                  item.status === "running" ? "bg-primary/10 border-primary/20" : "",
                  item.status === "done"    ? "bg-success/10 border-success/20" : "",
                  item.status === "error"   ? "bg-destructive/10 border-destructive/20" : "",
                  item.status === "pending" ? "bg-muted/40 border-border/40" : "",
                ].join(" ")}
              >
                <span className="flex-shrink-0">
                  {item.status === "pending" && <Clock        className="h-3.5 w-3.5 text-muted-foreground" />}
                  {item.status === "running" && <Loader2      className="h-3.5 w-3.5 text-primary animate-spin" />}
                  {item.status === "done"    && <CheckCircle2 className="h-3.5 w-3.5 text-success" />}
                  {item.status === "error"   && <XCircle      className="h-3.5 w-3.5 text-destructive" />}
                </span>
                <span className="font-medium flex-1">{poseLabel(item.command)}</span>
                <span className="text-xs text-muted-foreground">
                  {item.status === "pending" ? "čaká" : item.status === "running" ? "odosiela…" : item.status === "done" ? "hotovo" : "chyba"}
                </span>
                {item.error && (
                  <span className="text-xs text-destructive text-right break-words max-w-[240px]" title={item.error}>
                  {item.error}
                  </span>
                )}
              </div>
            ))}
          </div>
          {!isProcessing && (
            <Button
              variant="outline" size="sm"
              className="mt-3"
              onClick={() => { setQueue([]); clearResult(); }}
            >
              Vymazať
            </Button>
          )}
        </div>
      )}

      {!transcript && queue.length === 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium text-muted-foreground">Dostupné pózy</p>
          <div className="flex flex-wrap gap-1.5">
            {Object.values(POSE_LABELS).map((name) => (
              <Badge key={name} variant="outline" className="py-1 px-2.5 text-xs font-normal text-muted-foreground">
                {name}
              </Badge>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}
