import { Select } from "@/components/ui/select";
import { SPEECH_LANGUAGE_OPTIONS, SPEECH_SPEED_OPTIONS } from "@/lib/voiceLines";

type Props = {
  language: string;
  speed: number;
  onChange: (language: string, speed: number) => void;
};

const COMPACT = "h-8 text-xs md:text-xs";

// language and speed of robot speech, for speech settings
export function SpeechVoiceFields({ language, speed, onChange }: Props) {
  return (
    <>
      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">Jazyk reči</span>
        <Select
          value={language}
          onValueChange={(next) => onChange(next, speed)}
          options={SPEECH_LANGUAGE_OPTIONS}
          placeholder="Jazyk"
          label="Jazyk reči"
          className={COMPACT}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">Rýchlosť reči</span>
        <Select
          value={String(speed)}
          onValueChange={(next) => onChange(language, Number(next))}
          options={SPEECH_SPEED_OPTIONS}
          placeholder="Rýchlosť"
          label="Rýchlosť reči"
          className={COMPACT}
        />
      </label>
    </>
  );
}
