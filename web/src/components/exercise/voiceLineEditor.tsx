import { Loader2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { VoiceLineFields } from "@/components/voice/voiceLineFields";
import type { useFrameVoiceLine } from "@/hooks/useFrameVoiceLine";

type Props = {
  id: string;
  voice: ReturnType<typeof useFrameVoiceLine>;
};

// Text NAO says on frame, typed or dictated, with try on robot
export function VoiceLineEditor({ id, voice }: Props) {
  return (
    <div className="pt-5 flex flex-col gap-2">
      <VoiceLineFields
        id={id}
        value={voice.text}
        language={voice.language}
        speed={voice.speed}
        onChange={voice.setText}
        onVoiceChange={voice.changeVoice}
        onCommit={voice.commitValue}
        onError={(action, err) => voice.showStatus("error", `${action}: ${err instanceof Error ? err.message : String(err)}`)}
        saved={voice.saved}
      />
      <div className="flex items-center">
        <Button variant="outline" size="sm" className="ml-auto shrink-0" onClick={voice.say} disabled={voice.saying}>
          {voice.saying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
          Povedz
        </Button>
      </div>
    </div>
  );
}
