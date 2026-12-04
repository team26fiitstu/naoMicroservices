import { useEffect, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { SpeechVoiceFields } from "@/components/voice/speechVoiceFields";
import { VoiceLineInput } from "@/components/voice/voiceLineInput";
import type { ActionStateContent, ChoreographyState } from "@/lib/choreography";
import { listPoses, poseOptionLabel, type PoseCommand } from "@/lib/poses";
import { DEFAULT_SPEECH_LANGUAGE, DEFAULT_SPEECH_SPEED } from "@/lib/voiceLines";

type Props = {
  state: ChoreographyState;
  mode: "pose" | "voice";
  onSave: (content: ActionStateContent) => Promise<boolean>;
  onError: (action: string, err: unknown) => void;
  onInfo: (message: string) => void;
};

export function ActionStateEditor({ state, mode, onSave, onError, onInfo }: Props) {
  const [editing, setEditing] = useState(false);
  const [pose, setPose] = useState(state.pose ?? "");
  const [text, setText] = useState(state.voice_line?.text ?? "");
  const [language, setLanguage] = useState(state.voice_line?.lang ?? DEFAULT_SPEECH_LANGUAGE);
  const [speed, setSpeed] = useState(state.voice_line?.speed ?? DEFAULT_SPEECH_SPEED);
  const [poses, setPoses] = useState<PoseCommand[] | null>(null);
  const [posesError, setPosesError] = useState(false);

  useEffect(() => {
    if (mode !== "pose" || !editing) return;
    listPoses().then(setPoses).catch((err: unknown) => {
      setPosesError(true);
      onError("Načítanie póz zlyhalo", err);
    });
  }, [editing, mode, onError]);

  const resetVoiceFields = () => {
    setText(state.voice_line?.text ?? "");
    setLanguage(state.voice_line?.lang ?? DEFAULT_SPEECH_LANGUAGE);
    setSpeed(state.voice_line?.speed ?? DEFAULT_SPEECH_SPEED);
  };

  const saveVoice = async (nextText: string, nextLanguage: string, nextSpeed: number) => {
    const trimmed = nextText.trim();
    if (!trimmed) {
      onError("Uloženie repliky zlyhalo", new Error("Hlasová replika nemôže byť prázdna."));
      resetVoiceFields();
      return;
    }
    const saved = await onSave({ voice_line: { text: trimmed, lang: nextLanguage, speed: nextSpeed } });
    if (!saved) resetVoiceFields();
  };

  const changePose = async (nextPose: string) => {
    setPose(nextPose);
    if (!await onSave({ pose: nextPose })) setPose(state.pose ?? "");
  };

  return (
    <div className="space-y-2">
      <Button
        size="sm"
        variant={editing ? "secondary" : "outline"}
        className="w-full"
        onClick={() => {
          if (!editing) setPosesError(false);
          setEditing(!editing);
        }}
      >
        <ArrowLeftRight className="h-3.5 w-3.5" />
        {mode === "pose" ? "Zmeniť pózu" : "Zmeniť repliku"}
      </Button>
      {editing && mode === "pose" && (
        <div className="space-y-1.5">
          <Select
            value={pose}
            onValueChange={(value) => void changePose(value)}
            options={(poses ?? []).map(({ name }) => ({ value: name, label: poseOptionLabel(name) }))}
            placeholder="Vyberte pózu…"
            label="Póza robota"
            disabled={!poses?.length}
          />
          {!poses && !posesError && <p className="text-xs text-muted-foreground">Načítavam pózy…</p>}
          {posesError && <p className="text-xs text-destructive">Pózy sa nepodarilo načítať.</p>}
        </div>
      )}
      {editing && mode === "voice" && (
        <VoiceLineInput
          id={`action-voice-edit-${state.id}`}
          value={text}
          onChange={setText}
          onCommit={(nextText) => void saveVoice(nextText, language, speed)}
          settings={
            <SpeechVoiceFields
              language={language}
              speed={speed}
              onChange={(nextLanguage, nextSpeed) => {
                setLanguage(nextLanguage);
                setSpeed(nextSpeed);
                void saveVoice(text, nextLanguage, nextSpeed);
              }}
            />
          }
          onError={onError}
          onInfo={onInfo}
        />
      )}
    </div>
  );
}
