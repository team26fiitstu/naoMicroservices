import { VoiceLineFields } from "@/components/voice/voiceLineFields";
import type { useFrameVoiceLine } from "@/hooks/useFrameVoiceLine";
import { failureText } from "@/lib/errors";

type Props = {
  id: string;
  voice: ReturnType<typeof useFrameVoiceLine>;
};

// Text NAO says on frame, typed or dictated, with try on robot
export function VoiceLineEditor({ id, voice }: Props) {
  return (
    <div className="pt-5">
      <VoiceLineFields
        id={id}
        value={voice.text}
        language={voice.language}
        speed={voice.speed}
        onChange={voice.setText}
        onVoiceChange={voice.changeVoice}
        onCommit={voice.commitValue}
        onError={(action, err) => voice.showStatus("error", failureText(action, err))}
        onInfo={(message) => voice.showStatus("info", message)}
        onSay={voice.say}
        saying={voice.saying}
        saved={voice.saved}
      />
    </div>
  );
}
