import { useState, type DragEvent } from "react";
import { ConfirmDialog } from "@/components/ui/confirmDialog";
import { FrameImage } from "@/components/exercise/frameImage";
import { FrameMenu } from "@/components/exercise/frameMenu";
import { FrameVoiceLines } from "@/components/exercise/frameVoiceLines";
import type { StatusType } from "@/hooks/useStatus";
import type { Frame } from "@/lib/frames";

type Props = {
  frame: Frame;
  position: number;
  exerciseId: string;
  onDelete: () => void;
  deleting: boolean;
  showStatus: (type: StatusType, text: string) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOver: (e: DragEvent) => void;
};

// Frame in timeline: compact row on mobile, card with what NAO says on desktop
export function FrameCard({ frame, position, exerciseId, onDelete, deleting, showStatus, ...dragProps }: Props) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  // shared by mobile and desktop, pulled into padding so its icon lines up with content edge
  const menu = (
    <div className="ml-auto -my-1.5 -mr-2">
      <FrameMenu angles={frame.angles} deleting={deleting} onDelete={() => setConfirmDelete(true)} />
    </div>
  );

  return (
    <div
      draggable
      {...dragProps}
      className={[
        "w-full md:w-64 md:shrink-0 rounded-base border bg-card text-card-foreground shadow-sm",
        "transition-all duration-150 cursor-grab active:cursor-grabbing",
        deleting ? "opacity-40 pointer-events-none" : "",
      ].join(" ")}
    >
      {/* mobile: compact row */}
      <div className="flex md:hidden items-center gap-3 p-(--layout-gap)">
        <FrameImage frame={frame} exerciseId={exerciseId} className="w-14 h-14 shrink-0 object-cover" />
        <span className="text-sm font-medium text-foreground tabular-nums">{position + 1}</span>
        {menu}
      </div>

      {/* desktop: image takes free height when page fills screen, speech block keeps its size */}
      <div className="hidden md:flex h-full flex-col gap-3 p-(--layout-gap)">
        <div className="flex items-center">
          <span className="text-sm font-medium text-foreground tabular-nums">{position + 1}</span>
          {menu}
        </div>
        <div className="fill-screen:min-h-0 fill-screen:flex-1">
          <FrameImage frame={frame} exerciseId={exerciseId} className="h-70 w-full object-cover fill-screen:h-full fill-screen:min-h-40" />
        </div>
        <FrameVoiceLines exerciseId={exerciseId} frameIdx={frame.idx} showStatus={showStatus} />
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Odstrániť snímku?"
        description={`Snímka ${position + 1} sa natrvalo odstráni z cvičenia.`}
        confirmLabel="Odstrániť"
        onConfirm={onDelete}
      />
    </div>
  );
}
