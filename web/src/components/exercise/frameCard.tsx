import { useState, type DragEvent } from "react";
import { ConfirmDialog } from "@/components/ui/confirmDialog";
import { AnglesTooltip } from "@/components/exercise/anglesTooltip";
import { FrameImage } from "@/components/exercise/frameImage";
import { FrameMenu } from "@/components/exercise/frameMenu";
import { VoiceLineEditor } from "@/components/exercise/voiceLineEditor";
import { useFrameVoiceLine } from "@/hooks/useFrameVoiceLine";
import type { StatusType } from "@/hooks/useStatus";
import type { Frame } from "@/lib/frames";
import type { PoseCommand } from "@/lib/poses";

type Props = {
  frame: Frame;
  position: number;
  exerciseId: string;
  poses: PoseCommand[];
  onInsertBefore: (pose: string) => void;
  onInsertAfter: (pose: string) => void;
  onDelete: () => void;
  inserting: boolean;
  deleting: boolean;
  showStatus: (type: StatusType, text: string) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOver: (e: DragEvent) => void;
};

// Frame in timeline: compact row on mobile, card with voice line on desktop
export function FrameCard({
  frame,
  position,
  exerciseId,
  poses,
  onInsertBefore,
  onInsertAfter,
  onDelete,
  inserting,
  deleting,
  showStatus,
  ...dragProps
}: Props) {
  const voice = useFrameVoiceLine(exerciseId, frame.idx, showStatus);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // shared by mobile and desktop layouts
  const menu = (
    <FrameMenu
      poses={poses}
      busy={inserting || deleting}
      onInsertBefore={onInsertBefore}
      onInsertAfter={onInsertAfter}
      onDelete={() => setConfirmDelete(true)}
    />
  );

  return (
    <div
      draggable
      {...dragProps}
      className={[
        "w-full md:w-60 md:shrink-0 rounded-base border bg-card text-card-foreground shadow-sm",
        "transition-all duration-150 cursor-grab active:cursor-grabbing",
        deleting ? "opacity-40 pointer-events-none" : "",
      ].join(" ")}
    >
      {/* mobile: compact row */}
      <div className="flex md:hidden items-center gap-3 p-(--layout-gap)">
        <FrameImage frame={frame} exerciseId={exerciseId} className="w-14 h-14 shrink-0 object-cover" />
        <span className="text-sm font-medium text-foreground tabular-nums">{position + 1}</span>
        <div className="ml-auto -my-1.5 -mr-2">{menu}</div>
      </div>

      {/* desktop: vertical card */}
      <div className="hidden md:flex flex-col h-full p-(--layout-gap)">
        {/* menu button pulled into padding, so its icon lines up with content edge */}
        <div className="mb-3 flex items-center">
          <span className="text-sm font-medium text-foreground tabular-nums">{position + 1}</span>
          <div className="ml-auto -my-1.5 -mr-2">{menu}</div>
        </div>

        <div className="flex-1 fill-screen:min-h-0">
          <FrameImage frame={frame} exerciseId={exerciseId} className="w-full min-h-32 fill-screen:h-full fill-screen:min-h-0 fill-screen:object-cover" />
        </div>

        <AnglesTooltip angles={frame.angles} />

        <div className="mt-auto">
          <VoiceLineEditor id={`voice-text-${frame.idx}`} voice={voice} />
        </div>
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
