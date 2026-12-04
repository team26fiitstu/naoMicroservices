import { useEffect, useState, type FormEvent } from "react";
import { Loader2, Plus } from "lucide-react";
import { SpeechVoiceFields } from "@/components/voice/speechVoiceFields";
import { VoiceLineInput } from "@/components/voice/voiceLineInput";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { DEFAULT_SPEECH_LANGUAGE, DEFAULT_SPEECH_SPEED } from "@/lib/voiceLines";
import { listPoses, poseOptionLabel, type PoseCommand } from "@/lib/poses";
import type { ActionStateContent } from "@/lib/choreography";

type Props = {
  mode: "voice" | "pose";
  onCreated: (content: ActionStateContent) => Promise<boolean>;
  onError: (action: string, err: unknown) => void;
  onInfo: (message: string) => void;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
};

export function ActionStateForm({ mode, onCreated, onError, onInfo, busy, onBusyChange }: Props) {
  const [pose, setPose] = useState("");
  const [text, setText] = useState("");
  const [language, setLanguage] = useState(DEFAULT_SPEECH_LANGUAGE);
  const [speed, setSpeed] = useState(DEFAULT_SPEECH_SPEED);
  const [poses, setPoses] = useState<PoseCommand[] | null>(null);
  const [loadingError, setLoadingError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (mode !== "pose") return;
    listPoses().then(setPoses).catch(setLoadingError);
  }, [mode]);

  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const voiceText = text.trim();
    let content: ActionStateContent;
    if (mode === "pose") {
      if (!pose) return;
      content = { pose };
    } else {
      if (!voiceText) return;
      content = { voice_line: { text: voiceText, lang: language, speed } };
    }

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

  return (
    <form className="space-y-3" onSubmit={create}>
      {mode === "pose" && (
        <div className="space-y-1.5">
          <Select
            value={pose}
            onValueChange={setPose}
            options={(poses ?? []).map(({ name }) => ({ value: name, label: poseOptionLabel(name) }))}
            placeholder="Vyberte pózu…"
            label="Póza robota"
            disabled={busy || saving || !poses?.length}
          />
          {!poses && !loadingError && <p className="text-xs text-muted-foreground">Načítavam pózy…</p>}
          {loadingError !== null && <p className="text-xs text-destructive">Pózy sa nepodarilo načítať.</p>}
        </div>
      )}

      {mode === "voice" && (
        <VoiceLineInput
          id="action-voice"
          value={text}
          onChange={setText}
          settings={
            <SpeechVoiceFields
              language={language}
              speed={speed}
              onChange={(nextLanguage, nextSpeed) => {
                setLanguage(nextLanguage);
                setSpeed(nextSpeed);
              }}
            />
          }
          onError={onError}
          onInfo={onInfo}
          disabled={busy || saving}
        />
      )}

      <Button
        size="sm"
        type="submit"
        disabled={
          busy || saving ||
          (mode === "pose" && (!pose || !poses?.length)) ||
          (mode === "voice" && !text.trim())
        }
      >
        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
        Vytvoriť stav
      </Button>
    </form>
  );
}
