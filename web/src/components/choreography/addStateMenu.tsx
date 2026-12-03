import { DropdownMenu } from "radix-ui";
import { BookOpen, ChevronDown, FilePlus2, Mic, PersonStanding, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MENU_CONTENT, MENU_ITEM } from "@/components/ui/menu";

export type AddStateMode = "existing" | "new" | "voice" | "pose";

type Props = {
  disabled?: boolean;
  onSelect: (mode: AddStateMode) => void;
};

const OPTIONS = [
  { mode: "existing", label: "Existujúce cvičenie", icon: BookOpen },
  { mode: "new", label: "Nové cvičenie (video alebo obrázok)", icon: FilePlus2 },
  { mode: "voice", label: "Hlasová replika", icon: Mic },
  { mode: "pose", label: "Existujúca póza robota", icon: PersonStanding },
] as const;

export function AddStateMenu({ disabled, onSelect }: Props) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button size="sm" variant="outline" disabled={disabled}>
          <Plus className="h-3.5 w-3.5" />
          Pridať stav
          <ChevronDown className="h-3.5 w-3.5" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} className={MENU_CONTENT}>
          {OPTIONS.map(({ mode, label, icon: Icon }) => (
            <DropdownMenu.Item
              key={mode}
              className={MENU_ITEM}
              onSelect={() => onSelect(mode)}
            >
              <Icon className="h-4 w-4 text-muted-foreground" />
              {label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
