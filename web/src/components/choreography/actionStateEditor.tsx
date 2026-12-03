import { useEffect, useState } from "react";
import { Select } from "@/components/ui/select";
import { VoiceLineFields } from "@/components/voice/voiceLineFields";
import type { ActionStateContent, ChoreographyState } from "@/lib/choreography";
import { listPoses, poseOptionLabel, type PoseCommand } from "@/lib/poses";
import { DEFAULT_SPEECH_LANGUAGE, DEFAULT_SPEECH_SPEED } from "@/lib/voiceLines";

type Props = {
  state: ChoreographyState;
  onSave: (content: ActionStateContent) => Promise<boolean>;
  onError: (action: string, err: unknown) => void;
};

export function ActionStateEditor({ state, onSave, onError }: Props) {
  const [pose, setPose] = useState(state.pose ?? "");
  const [text, setText] = useState(state.voice_line?.text ?? "");
  const [language, setLanguage] = useState(state.voice_line?.lang ?? DEFAULT_SPEECH_LANGUAGE);
  const [speed, setSpeed] = useState(state.voice_line?.speed ?? DEFAULT_SPEECH_SPEED);
  const [poses, setPoses] = useState<PoseCommand[] | null>(null);

  useEffect(() => {
    listPoses().then(setPoses).catch((err: unknown) => onError("Načítanie póz zlyhalo", err));
  }, [onError]);

  const save = async (nextPose: string, nextText: string, nextLanguage: string, nextSpeed: number) => {
    const trimmed = nextText.trim();
    const content: ActionStateContent = {
      ...(nextPose ? { pose: nextPose } : {}),
      ...(trimmed ? { voice_line: { text: trimmed, lang: nextLanguage, speed: nextSpeed } } : {}),
    };
    if (!content.pose && !content.voice_line) {
      onError("Stav nemôže byť prázdny", new Error("Pridajte pózu alebo hlasovú repliku."));
      return false;
    }
    return onSave(content);
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">Póza robota</p>
        <Select
          value={pose || "none"}
          onValueChange={(value) => {
            const nextPose = value === "none" ? "" : value;
            if (!nextPose && !text.trim()) {
              onError("Stav nemôže byť prázdny", new Error("Pridajte hlasovú repliku pred odstránením pózy."));
              return;
            }
            setPose(nextPose);
            void save(nextPose, text, language, speed);
          }}
          options={[
            { value: "none", label: "Bez pózy" },
            ...(poses ?? []).map(({ name }) => ({ value: name, label: poseOptionLabel(name) })),
          ]}
          placeholder="Vyberte pózu…"
          label="Póza robota"
          disabled={!poses}
        />
      </div>
      <VoiceLineFields
        id={`action-voice-edit-${state.id}`}
        value={text}
        language={language}
        speed={speed}
        onChange={setText}
        onVoiceChange={(nextLanguage, nextSpeed) => {
          setLanguage(nextLanguage);
          setSpeed(nextSpeed);
          void save(pose, text, nextLanguage, nextSpeed);
        }}
        onCommit={(nextText, nextLanguage, nextSpeed) => {
          void save(pose, nextText, nextLanguage, nextSpeed);
        }}
        onError={onError}
      />
    </div>
  );
}
