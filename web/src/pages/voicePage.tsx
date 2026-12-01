import { VoiceCommander } from "@/components/voice/voiceCommander";
import { AiBadge } from "@/components/voice/aiBadge";
import { Page } from "@/components/layout/page";
import { useAiMode } from "@/hooks/useAiMode";

export default function VoicePage() {
  const { aiAvailable, setAiAvailable } = useAiMode();
  return (
    <Page
      title="Hlasové príkazy"
      description={<span className="flex items-center gap-2">Povedzte názov pózy a robot ju vykoná. <AiBadge enabled={aiAvailable} /></span>}
    >
      <VoiceCommander onAiAvailable={setAiAvailable} />
    </Page>
  );
}
