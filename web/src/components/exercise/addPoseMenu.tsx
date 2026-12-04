import { DropdownMenu } from "radix-ui";
import { ChevronDown, Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MENU_CONTENT, MENU_ITEM } from "@/components/ui/menu";
import { poseOptionLabel, type PoseCommand } from "@/lib/poses";

type Props = { poses: PoseCommand[]; adding: boolean; disabled?: boolean; onAdd: (pose: string) => void };

// robot pose added as new last frame, moved by dragging like any frame
export function AddPoseMenu({ poses, adding, disabled, onAdd }: Props) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button size="sm" variant="outline" disabled={disabled || adding || poses.length === 0}>
          {adding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
          Pridať pózu
          <ChevronDown className="h-3.5 w-3.5" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} className={`${MENU_CONTENT} max-h-72 overflow-y-auto`}>
          {poses.map(({ name }) => (
            <DropdownMenu.Item key={name} className={MENU_ITEM} onSelect={() => onAdd(name)}>
              {poseOptionLabel(name)}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
