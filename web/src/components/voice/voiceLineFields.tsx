import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Play, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { blobToBase64, DEFAULT_SPEECH_LANGUAGE, DEFAULT_SPEECH_SPEED, SPEECH_LANGUAGES, SPEECH_SPEEDS } from "@/lib/voiceLines";

type Props = {
  id: string;
  value: string;
  language: string;
  speed: number;
  onChange: (value: string) => void;
  onVoiceChange: (language: string, speed: number) => void;
  onCommit?: (value: string, language: string, speed: number) => void;
  onError: (action: string, err: unknown) => void;
  onInfo?: (message: string) => void;
  onSay?: () => void;
  saying?: boolean;
  saved?: boolean;
  disabled?: boolean;
};

type Dictation = "idle" | "recording" | "transcribing";

export function VoiceLineFields({
  id,
  value,
  language = DEFAULT_SPEECH_LANGUAGE,
  speed = DEFAULT_SPEECH_SPEED,
  onChange,
  onVoiceChange,
  onCommit,
  onError,
  onInfo,
  onSay,
  saying,
  saved,
  disabled,
}: Props) {
  const [dictation, setDictation] = useState<Dictation>("idle");
  const recorder = useRef<MediaRecorder | null>(null);

  useEffect(() => () => {
    recorder.current?.stream.getTracks().forEach((track) => track.stop());
  }, []);

  const toggleDictation = async () => {
    if (dictation === "recording") {
      recorder.current?.stop();
      return;
    }
    if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported("audio/webm")) {
      onError("Diktovanie nie je v tomto prehliadači podporované", new Error("Použite Chrome alebo Edge."));
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      onError("Mikrofón nie je dostupný", err);
      return;
    }

    const chunks: Blob[] = [];
    const mediaRecorder = new MediaRecorder(stream, { mimeType: "audio/webm" });
    mediaRecorder.ondataavailable = (event) => chunks.push(event.data);
    mediaRecorder.onstop = async () => {
      stream.getTracks().forEach((track) => track.stop());
      setDictation("transcribing");
      try {
        const audio = await blobToBase64(new Blob(chunks, { type: "audio/webm" }));
        const { translation } = await api<{ translation?: string }>("/translate/webm", {
          method: "POST",
          json: { audio_file: audio, model: "large-v1" },
        });
        const recognized = translation?.trim();
        if (recognized) {
          const next = value.trim() ? `${value.trim()} ${recognized}` : recognized;
          onChange(next);
          onCommit?.(next, language, speed);
        } else {
          onInfo?.("Nič sa nerozpoznalo.");
        }
      } catch (err) {
        onError("Prepis reči zlyhal", err);
      } finally {
        setDictation("idle");
      }
    };
    mediaRecorder.start();
    recorder.current = mediaRecorder;
    setDictation("recording");
  };

  const changeLanguage = (next: string) => onVoiceChange(next, speed);
  const changeSpeed = (next: string) => onVoiceChange(language, Number(next));

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-xs font-medium text-foreground">Čo povie NAO</label>
      <Textarea
        id={id}
        placeholder="Napíšte alebo nadiktujte…"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => onCommit?.(value, language, speed)}
        disabled={disabled || dictation !== "idle"}
        className="min-h-18 resize-none px-2 py-1.5 text-xs md:text-xs"
      />
      <div className="grid grid-cols-2 gap-2">
        <Select
          value={language}
          onValueChange={changeLanguage}
          options={SPEECH_LANGUAGES.map(([option, label]) => ({ value: option, label }))}
          placeholder="Jazyk"
          label="Jazyk reči"
          disabled={disabled || dictation !== "idle"}
        />
        <Select
          value={String(speed)}
          onValueChange={changeSpeed}
          options={SPEECH_SPEEDS.map((rate) => ({ value: String(rate), label: `${rate} %` }))}
          placeholder="Rýchlosť"
          label="Rýchlosť reči"
          disabled={disabled || dictation !== "idle"}
        />
      </div>
      <div className="flex items-center gap-1">
        <Button
          type="button"
          variant={dictation === "recording" ? "destructive" : "ghost"}
          size="icon-sm"
          onClick={toggleDictation}
          disabled={disabled || dictation === "transcribing"}
          aria-label={dictation === "recording" ? "Zastaviť diktovanie" : "Diktovať text"}
          title={dictation === "recording" ? "Zastaviť diktovanie" : "Diktovať text"}
        >
          {dictation === "transcribing"
            ? <Loader2 className="h-4 w-4 animate-spin" />
            : dictation === "recording" ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-4 w-4" />}
        </Button>
        <span className="truncate text-[11px] text-muted-foreground" aria-live="polite">
          {dictation === "recording" ? "Nahrávam…" : dictation === "transcribing" ? "Prepisujem…" : saved ? "Uložené" : ""}
        </span>
        {onSay && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="ml-auto shrink-0"
            onClick={onSay}
            disabled={disabled || dictation !== "idle" || saying}
          >
            {saying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Povedz
          </Button>
        )}
      </div>
    </div>
  );
}

