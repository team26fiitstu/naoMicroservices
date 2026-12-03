import { DropdownMenu } from "radix-ui";
import { ChevronLeft, ChevronRight, Loader2, MoreHorizontal, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MENU_CONTENT, MENU_ITEM } from "@/components/ui/menu";
import { poseOptionLabel, type PoseCommand } from "@/lib/poses";

type Props = {
  poses: PoseCommand[];
  busy: boolean;
  onInsertBefore: (pose: string) => void;
  onInsertAfter: (pose: string) => void;
  onDelete: () => void;
};

// Frame options: insert pose before or after, or delete
export function FrameMenu({ poses, busy, onInsertBefore, onInsertAfter, onDelete }: Props) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Možnosti snímky" disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} className={MENU_CONTENT}>
          {([["Vložiť pózu pred", onInsertBefore, ChevronLeft], ["Vložiť pózu za", onInsertAfter, ChevronRight]] as const).map(
            ([label, onInsert, Icon]) => (
              <DropdownMenu.Sub key={label}>
                <DropdownMenu.SubTrigger className={MENU_ITEM} disabled={poses.length === 0}>
                  <Icon className="h-4 w-4 text-muted-foreground" />
                  {label}
                  <ChevronRight className="h-4 w-4 ml-auto text-muted-foreground" />
                </DropdownMenu.SubTrigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.SubContent sideOffset={4} className={`${MENU_CONTENT} max-h-72 overflow-y-auto`}>
                    {poses.map((p) => (
                      <DropdownMenu.Item key={p.name} className={MENU_ITEM} onSelect={() => onInsert(p.name)}>
                        {poseOptionLabel(p.name)}
                      </DropdownMenu.Item>
                    ))}
                  </DropdownMenu.SubContent>
                </DropdownMenu.Portal>
              </DropdownMenu.Sub>
            )
          )}
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item className={`${MENU_ITEM} text-destructive data-[highlighted]:text-destructive`} onSelect={onDelete}>
            <Trash2 className="h-4 w-4" />
            Odstrániť snímku
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
