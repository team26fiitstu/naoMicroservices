import { useEffect, useState, type FormEvent } from "react";
import { Loader2, Plus } from "lucide-react";
import { VoiceLineFields } from "@/components/voice/voiceLineFields";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { DEFAULT_SPEECH_LANGUAGE, DEFAULT_SPEECH_SPEED } from "@/lib/voiceLines";
import { listPoses, poseOptionLabel, type PoseCommand } from "@/lib/poses";
import type { ActionStateContent } from "@/lib/choreography";

type Props = {
  mode: "voice" | "pose";
  onCreated: (content: ActionStateContent) => Promise<boolean>;
  onError: (action: string, err: unknown) => void;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
};

export function ActionStateForm({ mode, onCreated, onError, busy, onBusyChange }: Props) {
  const [pose, setPose] = useState("");
  const [text, setText] = useState("");
  const [language, setLanguage] = useState(DEFAULT_SPEECH_LANGUAGE);
  const [speed, setSpeed] = useState(DEFAULT_SPEECH_SPEED);
  const [poses, setPoses] = useState<PoseCommand[] | null>(null);
  const [loadingError, setLoadingError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    listPoses().then(setPoses).catch(setLoadingError);
  }, []);

  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const voiceText = text.trim();
    const content: ActionStateContent = {
      ...(pose ? { pose } : {}),
      ...(voiceText ? { voice_line: { text: voiceText, lang: language, speed } } : {}),
    };
    if ((mode === "pose" && !pose) || (mode === "voice" && !voiceText)) return;

    setSaving(true);
    onBusyChange(true);
    try {
      if (await onCreated(content)) {
        setPose("");
        setText("");
        setLanguage(DEFAULT_SPEECH_LANGUAGE);
        setSpeed(DEFAULT_SPEECH_SPEED);
      }
    } catch (err) {
      onError("Vytvorenie stavu zlyhalo", err);
    } finally {
      setSaving(false);
      onBusyChange(false);
    }
  };

  const options = [
    { value: "none", label: "Bez pózy" },
    ...(poses ?? []).map(({ name }) => ({ value: name, label: poseOptionLabel(name) })),
  ];

  return (
    <form className="space-y-3" onSubmit={create}>
      {(mode === "pose" || mode === "voice") && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">
            Póza robota{mode === "voice" ? " (nepovinná)" : ""}
          </p>
          <Select
            value={pose || "none"}
            onValueChange={(value) => setPose(value === "none" ? "" : value)}
            options={options}
            placeholder="Vyberte pózu…"
            label="Póza robota"
            disabled={busy || saving || !poses}
          />
          {!poses && !loadingError && <p className="text-xs text-muted-foreground">Načítavam pózy…</p>}
          {loadingError !== null && <p className="text-xs text-destructive">Pózy sa nepodarilo načítať.</p>}
        </div>
      )}

      <VoiceLineFields
        id={`action-voice-${mode}`}
        value={text}
        language={language}
        speed={speed}
        onChange={setText}
        onVoiceChange={(nextLanguage, nextSpeed) => {
          setLanguage(nextLanguage);
          setSpeed(nextSpeed);
        }}
        onError={onError}
        disabled={busy || saving}
      />

      <Button
        size="sm"
        type="submit"
        disabled={
          busy || saving ||
          (mode === "pose" && (!pose || !poses)) ||
          (mode === "voice" && !text.trim())
        }
      >
        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
        Vytvoriť stav
      </Button>
    </form>
  );
}
