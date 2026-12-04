import { DropdownMenu } from "radix-ui";
import { ChevronRight, Loader2, MoreHorizontal, Ruler, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MENU_CONTENT, MENU_ITEM } from "@/components/ui/menu";

type Props = {
  angles: Record<string, number>;
  deleting: boolean;
  onDelete: () => void;
};

// frame details and actions kept out of card: joint angles and delete
export function FrameMenu({ angles, deleting, onDelete }: Props) {
  const joints = Object.entries(angles);
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Možnosti snímky" disabled={deleting}>
          {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} className={MENU_CONTENT}>
          <DropdownMenu.Sub>
            <DropdownMenu.SubTrigger className={MENU_ITEM} disabled={joints.length === 0}>
              <Ruler className="h-4 w-4 text-muted-foreground" />
              Uhly kĺbov
              <ChevronRight className="ml-auto h-4 w-4 text-muted-foreground" />
            </DropdownMenu.SubTrigger>
            <DropdownMenu.Portal>
              <DropdownMenu.SubContent sideOffset={4} className={`${MENU_CONTENT} w-56`}>
                <div className="max-h-64 overflow-y-auto">
                  {joints.map(([joint, angle]) => (
                    <div key={joint} className="flex justify-between gap-3 px-2 py-0.5 text-xs">
                      <span className="text-muted-foreground">{joint}</span>
                      <span className="font-mono tabular-nums">{typeof angle === "number" ? `${angle.toFixed(3)} rad` : angle}</span>
                    </div>
                  ))}
                </div>
              </DropdownMenu.SubContent>
            </DropdownMenu.Portal>
          </DropdownMenu.Sub>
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
