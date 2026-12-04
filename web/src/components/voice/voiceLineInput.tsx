import type { ReactNode } from "react";
import { Popover } from "radix-ui";
import { ChevronLeft, ChevronRight, Plus, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MENU_CONTENT } from "@/components/ui/menu";
import { Textarea } from "@/components/ui/textarea";
import { DictationButton } from "@/components/voice/dictationButton";
import { DICTATION_STATUS, useDictation } from "@/hooks/useDictation";

// several phrases said one after another, shown one at a time
type Phrases = { index: number; count: number; onShow: (index: number) => void; onAdd: () => void };

type Props = {
  id: string;
  value: string;
  onChange: (text: string) => void;
  onCommit?: (text: string) => void;
  onError: (action: string, err: unknown) => void;
  onInfo?: (message: string) => void;
  settings: ReactNode;
  phrases?: Phrases;
  disabled?: boolean;
};

const SMALL_ICON = "size-7";

// What NAO says: text typed or dictated, mic and speech settings inside field like in chat inputs
export function VoiceLineInput({ id, value, onChange, onCommit, onError, onInfo, settings, phrases, disabled }: Props) {
  const { dictation, toggle } = useDictation({
    onText: (text) => {
      const next = value.trim() ? `${value.trim()} ${text}` : text;
      onChange(next);
      onCommit?.(next);
    },
    onError,
    onInfo,
  });
  const busy = disabled || dictation !== "idle";

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-7 items-center gap-0.5">
        <label htmlFor={id} className="mr-auto text-xs font-medium text-foreground">Čo povie NAO</label>
        {phrases && phrases.count > 1 && (
          <>
            <Button variant="ghost" size="icon-sm" className={SMALL_ICON} onClick={() => phrases.onShow(phrases.index - 1)} disabled={busy || phrases.index === 0} aria-label="Predchádzajúca replika">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="min-w-8 text-center text-xs tabular-nums text-muted-foreground" aria-live="polite">{phrases.index + 1}/{phrases.count}</span>
            <Button variant="ghost" size="icon-sm" className={SMALL_ICON} onClick={() => phrases.onShow(phrases.index + 1)} disabled={busy || phrases.index === phrases.count - 1} aria-label="Nasledujúca replika">
              <ChevronRight className="h-4 w-4" />
            </Button>
          </>
        )}
        {phrases && (
          <Button variant="ghost" size="icon-sm" className={SMALL_ICON} onClick={phrases.onAdd} disabled={busy} aria-label="Pridať repliku" title="Pridať repliku">
            <Plus className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* bottom padding keeps text above controls */}
      <div className="relative">
        <Textarea
          id={id}
          placeholder="Napíšte alebo nadiktujte…"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onBlur={() => onCommit?.(value)}
          disabled={busy}
          className="h-24 min-h-24 resize-none px-2 pt-1.5 pb-9 text-xs md:text-xs"
        />
        <span className="pointer-events-none absolute bottom-2.5 left-2 text-[11px] text-muted-foreground" aria-live="polite">
          {DICTATION_STATUS[dictation]}
        </span>
        <div className="absolute right-1 bottom-1 flex items-center">
          <DictationButton dictation={dictation} onToggle={toggle} disabled={disabled} />
          <Popover.Root>
            <Popover.Trigger asChild>
              <Button variant="ghost" size="icon-sm" disabled={busy} aria-label="Nastavenia reči" title="Nastavenia reči">
                <Settings2 className="h-4 w-4" />
              </Button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content align="end" sideOffset={4} className={`${MENU_CONTENT} flex w-60 flex-col gap-3 p-3`}>
                {settings}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </div>
      </div>
    </div>
  );
}
