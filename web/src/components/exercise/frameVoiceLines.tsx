import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SpeechVoiceFields } from "@/components/voice/speechVoiceFields";
import { VoiceLineInput } from "@/components/voice/voiceLineInput";
import { useFrameVoiceLines, type EditableVoiceLine } from "@/hooks/useFrameVoiceLines";
import type { StatusType } from "@/hooks/useStatus";
import { failureText } from "@/lib/errors";
import { hasVoiceText } from "@/lib/voiceLines";

type Props = {
  exerciseId: string;
  frameIdx: number;
  showStatus: (type: StatusType, text: string) => void;
};

// What NAO says on frame: lines said one after another, one shown at a time so card keeps its size
export function FrameVoiceLines({ exerciseId, frameIdx, showStatus }: Props) {
  const voice = useFrameVoiceLines(exerciseId, frameIdx, showStatus);
  const { lines } = voice;
  const [shown, setShown] = useState(0);
  // last line shown after removing one at the end
  const index = Math.min(shown, lines.length - 1);
  const line = lines[index];

  return (
    <VoiceLineInput
      // own input per line, dictation started on line ends in it
      key={line.key}
      id={`voice-lines-${frameIdx}`}
      value={line.text}
      onChange={(text) => voice.editLine(line.key, { text })}
      onCommit={(text) => voice.saveLine(line.key, { text })}
      onError={(action, err) => showStatus("error", failureText(action, err))}
      onInfo={(message) => showStatus("info", message)}
      disabled={!voice.loaded}
      phrases={{
        index,
        count: lines.length,
        onShow: setShown,
        onAdd: () => {
          voice.addLine();
          setShown(lines.length);
        },
      }}
      settings={
        <>
          <PauseField line={line} onSave={(wait) => voice.saveLine(line.key, { wait })} />
          <SpeechVoiceFields language={voice.language} speed={voice.speed} onChange={voice.changeVoice} />
          {(lines.length > 1 || hasVoiceText(line.text)) && (
            <Button
              variant="ghost"
              size="sm"
              className="w-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              onClick={() => voice.removeLine(line.key)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Odstrániť repliku
            </Button>
          )}
        </>
      }
    />
  );
}

// pause before line, own text so field can be cleared while typing, number fixed on blur
function PauseField({ line, onSave }: { line: EditableVoiceLine; onSave: (seconds: number) => void }) {
  const [pause, setPause] = useState(String(line.wait));
  const commit = () => {
    const seconds = Math.max(0, Number(pause) || 0);
    setPause(String(seconds));
    onSave(seconds);
  };
  return (
    <label className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
      Pauza pred replikou
      <span className="flex items-center gap-1">
        <Input
          type="number"
          min={0}
          step={0.5}
          inputMode="decimal"
          value={pause}
          onChange={(event) => setPause(event.target.value)}
          onBlur={commit}
          className="h-8 w-14 px-1 text-center text-xs md:text-xs"
        />
        s
      </span>
    </label>
  );
}
