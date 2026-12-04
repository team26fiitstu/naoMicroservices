import { useEffect, useRef, useState, type DragEvent } from "react";
import { GripVertical } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { FrameCard } from "@/components/exercise/frameCard";
import { useDragReorder } from "@/hooks/useDragReorder";
import type { StatusType } from "@/hooks/useStatus";
import type { Frame } from "@/lib/frames";
import { cn } from "@/lib/utils";

type Props = {
  frames: Frame[];
  exerciseId: string;
  deletingAt: number | null;
  onDelete: (frameIdx: number) => void;
  onReorder: (frames: Frame[]) => void;
  showStatus: (type: StatusType, text: string) => void;
};

// Frame timeline, order changed by dragging between cards
export function FrameList({ frames, exerciseId, deletingAt, onDelete, onReorder, showStatus }: Props) {
  const drag = useDragReorder(frames, onReorder);

  // gap above horizontal scrollbar only when it is shown, otherwise cards reach bottom
  const scroller = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setScrolls(el.scrollWidth > el.clientWidth));
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, []);

  // slot before or after card, by cursor side
  const dragOver = (e: DragEvent, i: number) => {
    e.preventDefault();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    drag.over(e.clientX < rect.left + rect.width / 2 ? i : i + 1);
  };

  return (
    // fills screen like choreography graph, images stretch; basis-0 since page has only min-height
    <div className="space-y-3 fill-screen:flex fill-screen:min-h-[420px] fill-screen:flex-1 fill-screen:basis-0 fill-screen:flex-col">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-medium text-foreground">Snímky</h2>
        <Badge variant="secondary" className="tabular-nums">{frames.length}</Badge>
        <p className="ml-2 flex items-center gap-1 text-xs text-muted-foreground">
          <GripVertical className="h-3.5 w-3.5" />
          Poradie zmeníte pretiahnutím
        </p>
      </div>

      <div ref={scroller} className={cn("overflow-x-auto overflow-y-auto fill-screen:flex fill-screen:flex-1 fill-screen:basis-0 fill-screen:flex-col", scrolls && "pb-3")}>
        <div className="flex flex-col md:flex-row items-stretch gap-(--layout-gap) md:min-w-max fill-screen:min-h-0 fill-screen:flex-1 fill-screen:basis-0">
          {frames.map((frame, i) => (
            <div key={`${frame.idx}-${i}`} className="flex items-stretch gap-(--layout-gap)">
              {drag.overSlot === i && (
                <div className="md:w-0.5 md:self-stretch h-0.5 md:h-auto w-full bg-primary rounded-full shrink-0" />
              )}
              <FrameCard
                frame={frame}
                position={i}
                exerciseId={exerciseId}
                onDelete={() => onDelete(frame.idx)}
                deleting={deletingAt === frame.idx}
                showStatus={showStatus}
                onDragStart={() => drag.start(i)}
                onDragEnd={drag.end}
                onDragOver={(e) => dragOver(e, i)}
              />
            </div>
          ))}
          {drag.overSlot === frames.length && (
            <div className="w-0.5 self-stretch bg-primary rounded-full flex-shrink-0" />
          )}
        </div>
      </div>
    </div>
  );
}
