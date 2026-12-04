import { Loader2, Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Dictation } from "@/hooks/useDictation";

type Props = { dictation: Dictation; onToggle: () => void; disabled?: boolean };

// microphone that starts and stops dictation, spinner while text is recognized
export function DictationButton({ dictation, onToggle, disabled }: Props) {
  const label = dictation === "recording" ? "Zastaviť diktovanie" : "Diktovať text";
  return (
    <Button
      type="button"
      variant={dictation === "recording" ? "destructive" : "ghost"}
      size="icon-sm"
      onClick={onToggle}
      disabled={disabled || dictation === "transcribing"}
      aria-label={label}
      title={label}
    >
      {dictation === "transcribing"
        ? <Loader2 className="h-4 w-4 animate-spin" />
        : dictation === "recording" ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-4 w-4" />}
    </Button>
  );
}
