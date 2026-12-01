import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { BaseEdge, EdgeLabelRenderer, useInternalNode, useNodes, useReactFlow, useStore, type Edge, type EdgeProps, type InternalNode } from "@xyflow/react";
import type { BendPoint } from "@/lib/choreography";
import { cn } from "@/lib/utils";

export type EdgeMarkers = { plain: string; selected: string; next: string };
// run: next for transitions out of current state, dimmed for other ones
type TransitionEdgeData = {
  label: string;
  lane: number;
  opposite: boolean;
  markers: EdgeMarkers;
  bends?: BendPoint[];
  onRouteError: () => void;
  onBendsChange: (id: string, bends: BendPoint[]) => void;
  run?: "next" | "dimmed";
};
export type TransitionFlowEdge = Edge<TransitionEdgeData, "transition">;

type Point = BendPoint;

type Box = { x: number; y: number; width: number; height: number };
type Segment = { from: Point; to: Point; insertAt?: number };
type Drag = { pointerId: number; index: number; points: Point[]; cursor: Point; origin: Point; moved: boolean };

const NO_PADDING = { x: 0, y: 0 };

export function TransitionEdge({ id, source, target, data, selected }: EdgeProps<TransitionFlowEdge>) {
  const [segmentChoice, setSegmentChoice] = useState<{ index: number; fraction: number } | null>(null);
  const [preview, setPreview] = useState<Point[] | null>(null);
  const drag = useRef<Drag | null>(null);
  const controls = useRef<HTMLDivElement>(null);
  const { screenToFlowPosition } = useReactFlow();
  const from = useInternalNode(source);
  const to = useInternalNode(target);
  const nodes = useNodes();
  const zoom = useStore((state) => state.transform[2]);
  if (!from || !to || !data) return null;
  const start = handleCenter(from, "source");
  const end = handleCenter(to, "target");
  if (!start || !end) return null;

  const sourceBox = bounds(from);
  const targetBox = bounds(to);
  const obstacles = nodes.flatMap(({ id, position, measured }) =>
    id !== source && id !== target && measured?.width && measured.height
      ? [{ ...position, width: measured.width, height: measured.height }]
      : []);
  const labelScale = Math.max(1, 0.9 / zoom);
  const labelClearance = { x: Math.min(84, 11 + Array.from(data.label).length * 5.5) * labelScale, y: 14 * labelScale };
  const editable = !!selected && !data.run;
  const bends = (editable ? preview : null) ?? data.bends ?? [];
  const boxes = [sourceBox, targetBox, ...obstacles];
  const direct: Segment = { from: start, to: end };
  const clear = source !== target && data.lane === 0 &&
    !boxes.some((box) => crosses(direct, box));
  const segments = bends.length
    ? manualRoute(start, end, bends, sourceBox, targetBox)
    : clear
      ? [direct]
      : route(start, end, sourceBox, targetBox, obstacles, source === target, data, source < target, labelClearance);
  const automatic = bends.length
    ? endpointBends(start, end, bends, sourceBox, targetBox)
    : { outgoing: routeCorners(segments), incoming: [] };
  const allBends = [...automatic.outgoing, ...bends, ...automatic.incoming];
  const automaticHandles = [
    ...automatic.outgoing.map((point, index) => ({ point, index })),
    ...automatic.incoming.map((point, index) => ({
      point, index: automatic.outgoing.length + bends.length + index,
    })),
  ];
  const path = `M${start.x} ${start.y}` + segments.map(({ to }) => ` L${to.x} ${to.y}`).join("");
  const collision = bends.length > 0 && routeCrosses(segments, boxes);
  const label = placeLabel(routeMidpoint(segments), boxes, labelClearance, labelScale, editable);
  const routeWarning = "Prechod nesmie prechádzať cez stav.";
  const strokeWidth = Math.max(2.4, 1.8 / zoom);
  const marker = data.run === "next" ? data.markers.next : selected ? data.markers.selected : data.markers.plain;
  const gap = end.x - (sourceBox.x + sourceBox.width);
  const compact = end.y > sourceBox.y && end.y < sourceBox.y + sourceBox.height && gap > 0 && gap < 6 * strokeWidth;
  // The endpoint marker must fit between tightly spaced cards. Repeat its
  // direction on the final approach where the full marker remains visible.
  const approach = compact ? segments.at(-3) : undefined;
  const cueStart = approach && mix(approach.from, approach.to, 0.25);
  const cueEnd = approach && mix(approach.from, approach.to, 0.5);
  const opacity = data.run === "dimmed" ? 0.38 : undefined;


  const graphPoint = (event: PointerEvent) =>
    screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: false });
  const chosenSegment = segmentChoice && segments[segmentChoice.index];
  const chosenPoint = chosenSegment && mix(chosenSegment.from, chosenSegment.to, segmentChoice.fraction);

  const saveBends = (points: Point[]) => {
    if (points.length && routeCrosses(manualRoute(start, end, points, sourceBox, targetBox), boxes)) {
      data.onRouteError();
      return;
    }
    setSegmentChoice(null);
    data.onBendsChange(id, points);
  };
  const insertBend = (segment: Segment, point = mix(segment.from, segment.to, 0.5), points = bends, index = segment.insertAt ?? 0) => ({
    index,
    points: [...points.slice(0, index), point, ...points.slice(index)],
  });
  const removeBend = (index: number, points = bends) => saveBends(points.filter((_, i) => i !== index));
  const removeBendFromEvent = (event: MouseEvent | KeyboardEvent, index: number, points = bends) => {
    event.preventDefault();
    event.stopPropagation();
    removeBend(index, points);
  };
  const removeBendFromKey = (event: KeyboardEvent, index: number, points = bends) => {
    if (event.key === "Delete" || event.key === "Backspace") removeBendFromEvent(event, index, points);
  };
  const beginDrag = (event: PointerEvent<Element>, index: number, points: Point[], captureOnControls = false) => {
    if (event.button !== 0 || !event.isPrimary || !controls.current) return;
    event.stopPropagation();
    const capture = captureOnControls ? controls.current : event.currentTarget;
    capture.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, index, points, cursor: graphPoint(event), origin: points[index], moved: false };
  };
  const moveDrag = (event: PointerEvent) => {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointerId) return;
    const cursor = graphPoint(event);
    if (!current.moved && distance(cursor, current.cursor) * zoom < 2) return;
    const point = { x: current.origin.x + cursor.x - current.cursor.x, y: current.origin.y + cursor.y - current.cursor.y };
    if (boxes.some((box) => inside(point, box, NO_PADDING))) return;
    current.points = current.points.map((previous, index) => index === current.index ? point : previous);
    current.moved = true;
    setPreview(current.points);
  };
  const finishDrag = (event: PointerEvent, save: boolean) => {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointerId) return;
    drag.current = null;
    setPreview(null);
    if (save && current.moved) {
      const { outgoing, incoming } = endpointBends(start, end, current.points, sourceBox, targetBox);
      saveBends([...outgoing, ...current.points, ...incoming]);
    }
  };

  const chooseSegment = (event: PointerEvent<SVGLineElement>, segment: Segment, index: number) => {
    if (event.button !== 0 || !event.isPrimary) return;
    const cursor = graphPoint(event);
    const dx = segment.to.x - segment.from.x;
    const dy = segment.to.y - segment.from.y;
    const length = Math.hypot(dx, dy);
    if (!length) return;
    const projection = ((cursor.x - segment.from.x) * dx + (cursor.y - segment.from.y) * dy) / (length * length);
    // Keep the new point a few pixels away from the adjacent controls.
    const inset = Math.min(0.25, 5 / (length * zoom));
    const fraction = Math.max(inset, Math.min(1 - inset, projection));
    setSegmentChoice({ index, fraction });
    const point = mix(segment.from, segment.to, fraction);
    const points = bends.length ? bends : automatic.outgoing;
    const insertAt = bends.length
      ? segment.insertAt ?? 0
      : segments.slice(0, index).filter(({ to }) => points.includes(to)).length;
    const draft = insertBend(segment, point, points, insertAt);
    beginDrag(event, draft.index, draft.points, true);
  };

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={`url(#${marker}${compact ? "-compact" : ""})`}
        style={{
          strokeWidth,
          stroke: data.run === "next" ? "var(--success)" : collision && !data.run ? "var(--destructive)" : selected ? "var(--info)" : "var(--foreground)",
          strokeDasharray: collision && !data.run ? `${6 / zoom} ${4 / zoom}` : undefined,
          opacity,
          strokeLinecap: "round",
          strokeLinejoin: "miter",
        }}
        interactionWidth={Math.max(16, 10 / zoom)}
      />
      {editable && !preview && (
        <g>
          {chosenSegment && segmentChoice && (
            <line
              x1={chosenSegment.from.x} y1={chosenSegment.from.y} x2={chosenSegment.to.x} y2={chosenSegment.to.y}
              stroke="var(--info)" strokeWidth={strokeWidth + 4 / zoom} opacity={0.45}
              pointerEvents="none"
            />
          )}
          {segments.map((segment, index) => (
            <line
              key={index}
              data-transition-segment={index}
              x1={segment.from.x} y1={segment.from.y} x2={segment.to.x} y2={segment.to.y}
              className="nodrag nopan cursor-crosshair hover:stroke-info/20"
              stroke="transparent" strokeWidth={Math.max(14, 12 / zoom)} pointerEvents="stroke"
              style={{ touchAction: "none" }}
              onPointerDown={(event) => chooseSegment(event, segment, index)}
              onClick={(event) => event.stopPropagation()}
            />
          ))}
          {chosenPoint && segmentChoice && (
            <circle cx={chosenPoint.x} cy={chosenPoint.y} r={3.5 / zoom} fill="var(--info)" pointerEvents="none" />
          )}
        </g>
      )}
      {cueStart && cueEnd && (
        <path
          d={`M${cueStart.x} ${cueStart.y} L${cueEnd.x} ${cueEnd.y}`}
          stroke="transparent"
          strokeWidth={strokeWidth}
          markerEnd={`url(#${marker})`}
          opacity={opacity}
          pointerEvents="none"
          aria-hidden
        />
      )}
      <EdgeLabelRenderer>
        {editable && (
          <div
            ref={controls}
            onClick={(event) => event.stopPropagation()}
            onPointerMove={moveDrag}
            onPointerUp={(event) => finishDrag(event, true)}
            onLostPointerCapture={(event) => finishDrag(event, false)}
            onPointerCancel={(event) => finishDrag(event, false)}
          >
            {segments.map((segment, index) => {
              if (distance(segment.from, segment.to) * zoom < 32) return null;
              const point = mix(segment.from, segment.to, 0.5);
              return (
                <button
                  key={index}
                  type="button"
                  aria-label={`Pridať bod ohybu na úseku ${index + 1}`}
                  title="Potiahnutím pridáte bod ohybu"
                  data-transition-midpoint
                  className="nodrag nopan pointer-events-auto absolute size-2.5 cursor-grab rounded-full border border-info bg-card/80 opacity-0 hover:opacity-100 focus-visible:opacity-100"
                  style={{ transform: `translate(-50%, -50%) translate(${point.x}px, ${point.y}px) scale(${labelScale})`, touchAction: "none", zIndex: 1 }}
                  onPointerDown={(event) => {
                    const { points, index: insertAt } = insertBend(segment);
                    beginDrag(event, insertAt, points, true);
                  }}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (event.detail === 0) saveBends(insertBend(segment).points);
                  }}
                />
              );
            })}
            {automaticHandles.map(({ point, index }, handleIndex) => (
              <button
                key={index}
                type="button"
                aria-label={`Automatický bod ohybu ${handleIndex + 1}`}
                title="Potiahnutím bod posuniete. Pravým kliknutím ho odstránite."
                data-transition-automatic-bend
                data-transition-bend-preview={preview ? "" : undefined}
                disabled={preview !== null}
                className="nodrag nopan pointer-events-auto absolute size-3 cursor-grab rounded-full border border-info bg-card disabled:pointer-events-none"
                style={{ transform: `translate(-50%, -50%) translate(${point.x}px, ${point.y}px) scale(${labelScale})`, touchAction: "none", zIndex: 2 }}
                onPointerDown={(event) => beginDrag(event, index, allBends, true)}
                onContextMenu={(event) => removeBendFromEvent(event, index, allBends)}
                onKeyDown={(event) => removeBendFromKey(event, index, allBends)}
              />
            ))}
            {bends.map((point, index) => (
              <button
                key={index}
                type="button"
                aria-label={`Bod ohybu ${index + 1}`}
                title="Potiahnutím bod posuniete. Pravým kliknutím ho odstránite."
                data-transition-bend
                className="nodrag nopan pointer-events-auto absolute size-3 cursor-grab rounded-full border-2 border-info bg-card"
                style={{ transform: `translate(-50%, -50%) translate(${point.x}px, ${point.y}px) scale(${labelScale})`, touchAction: "none", zIndex: 2 }}
                onPointerDown={(event) => beginDrag(event, index, bends)}
                onClick={(event) => event.stopPropagation()}
                onDoubleClick={(event) => removeBendFromEvent(event, index)}
                onContextMenu={(event) => removeBendFromEvent(event, index)}
                onKeyDown={(event) => removeBendFromKey(event, index)}
              />
            ))}
          </div>
        )}
        <div
          data-transition-label
          title={collision && !data.run ? `${data.label} — ${routeWarning}` : data.label}
          style={{ transform: `translate(-50%, -50%) translate(${label.x}px, ${label.y}px) scale(${labelScale})` }}
          className={cn(
            "nodrag nopan pointer-events-auto absolute max-w-40 cursor-pointer truncate rounded-base border bg-card px-2 py-0.5 text-[11px] font-medium text-foreground shadow-sm",
            data.run === "next" && "border-success bg-[color-mix(in_oklab,var(--success)_12%,var(--card))]",
            data.run === "dimmed" && "cursor-default opacity-35",
            !data.run && collision && "border-destructive text-destructive",
            !data.run && !collision && selected && "border-info bg-[color-mix(in_oklab,var(--info)_12%,var(--card))]",
          )}
        >
          {data.label}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

function bounds(node: InternalNode): Box {
  return { ...node.internals.positionAbsolute, width: node.measured.width ?? 0, height: node.measured.height ?? 0 };
}

function handleCenter(node: InternalNode, type: "source" | "target"): Point | undefined {
  const handle = node.internals.handleBounds?.[type]?.[0];
  if (!handle) return;
  const position = node.internals.positionAbsolute;
  return { x: position.x + handle.x + handle.width / 2, y: position.y + handle.y + handle.height / 2 };
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const mix = (a: Point, b: Point, ratio: number): Point =>
  ({ x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio });

// Intersect the open rectangle with the segment in parameter space.
function crosses({ from, to }: Segment, box: Box): boolean {
  let enter = 0;
  let leave = 1;
  for (const [start, end, low, high] of [
    [from.x, to.x, box.x, box.x + box.width],
    [from.y, to.y, box.y, box.y + box.height],
  ]) {
    if (start === end) {
      if (start <= low || start >= high) return false;
      continue;
    }
    const a = (low - start) / (end - start);
    const b = (high - start) / (end - start);
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
  }
  return enter < leave;
}

const lineSegments = (points: Point[]) => points.slice(1).map((to, i) => ({ from: points[i], to }));

function routeCorners(segments: Segment[]): Point[] {
  return segments.slice(0, -1).flatMap(({ from, to }, index) => {
    const next = segments[index + 1].to;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const nextDx = next.x - to.x;
    const nextDy = next.y - to.y;
    const turns = Math.abs(dx * nextDy - dy * nextDx) > 1e-6 || dx * nextDx + dy * nextDy < 0;
    return turns ? [to] : [];
  });
}

function routeMidpoint(segments: Segment[]): Point {
  const lengths = segments.map(({ from, to }) => distance(from, to));
  let remaining = lengths.reduce((total, length) => total + length, 0) / 2;
  for (const [index, { from, to }] of segments.entries()) {
    const length = lengths[index];
    if (length && remaining <= length) return mix(from, to, remaining / length);
    remaining -= length;
  }
  return segments[0].from;
}

function manualRoute(start: Point, end: Point, bends: Point[], source: Box, target: Box): Segment[] {
  const first = bends[0];
  const last = bends[bends.length - 1];
  const { outgoing, incoming } = endpointBends(start, end, bends, source, target);
  const segments: Segment[] = [
    ...lineSegments([start, ...outgoing, first]).map((segment) => ({ ...segment, insertAt: 0 })),
    ...lineSegments(bends).map((segment, index) => ({ ...segment, insertAt: index + 1 })),
    ...lineSegments([last, ...incoming, end]).map((segment) => ({ ...segment, insertAt: bends.length })),
  ].filter(({ from, to }) => distance(from, to) > 0);
  return segments.length ? segments : [{ from: start, to: end }];
}

function endpointBends(start: Point, end: Point, bends: Point[], source: Box, target: Box) {
  return {
    outgoing: endpointTurns(start, bends[0], source, 1),
    incoming: endpointTurns(end, bends[bends.length - 1], target, -1).reverse(),
  };
}

function endpointTurns(handle: Point, bend: Point, box: Box, direction: number): Point[] {
  if (!crosses({ from: handle, to: bend }, box)) return [];
  const x = handle.x + direction * 16;
  const y = bend.y < box.y || bend.y > box.y + box.height
    ? bend.y
    : bend.y < handle.y ? box.y - 16 : box.y + box.height + 16;
  const turns = [{ x, y: handle.y }, { x, y }];
  if (y !== bend.y && x !== bend.x) turns.push({ x: bend.x, y });
  return turns;
}

function inside(p: Point, box: Box, padding: Point) {
  return p.x > box.x - padding.x && p.x < box.x + box.width + padding.x &&
    p.y > box.y - padding.y && p.y < box.y + box.height + padding.y;
}

function routeCrosses(segments: Segment[], boxes: Box[]): boolean {
  return segments.some((segment) => boxes.some((box) => crosses(segment, box)));
}

function placeLabel(midpoint: Point, boxes: Box[], padding: Point, scale: number, editable: boolean): Point {
  const preferred = { x: midpoint.x, y: midpoint.y - (editable ? 18 * scale : 0) };
  const free = (point: Point) => !boxes.some((box) => inside(point, box, padding));
  if (free(preferred)) return preferred;

  const vertical = boxes.filter((box) => inside(preferred, box, padding));
  const above = Math.min(...vertical.map((box) => box.y)) - padding.y - 2;
  const below = Math.max(...vertical.map((box) => box.y + box.height)) + padding.y + 2;
  const candidates = [
    { x: midpoint.x, y: above },
    { x: midpoint.x, y: below },
    { x: Math.min(...vertical.map((box) => box.x)) - padding.x - 2, y: preferred.y },
    { x: Math.max(...vertical.map((box) => box.x + box.width)) + padding.x + 2, y: preferred.y },
  ];
  const nearby = candidates.filter(free).sort((a, b) => distance(a, preferred) - distance(b, preferred))[0];
  if (nearby) return nearby;

  const top = Math.min(...boxes.map((box) => box.y)) - padding.y - 2;
  const bottom = Math.max(...boxes.map((box) => box.y + box.height)) + padding.y + 2;
  return { x: midpoint.x, y: preferred.y - top < bottom - preferred.y ? top : bottom };
}

function route(start: Point, end: Point, from: Box, to: Box, obstacles: Box[], loop: boolean,
  { lane, opposite }: TransitionEdgeData, sourceFirst: boolean, labelClearance: Point): Segment[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const spacing = Math.hypot(dx, dy);
  const width = Math.max(from.width, to.width);
  const height = Math.max(from.height, to.height);
  const bend = Math.max(height * 1.65, spacing * 0.34) + lane * 38;
  const forward = end.x > start.x;
  const sameRow = from.y < to.y + to.height && to.y < from.y + from.height;
  const boxes = [from, to, ...obstacles];
  const direction = Math.sign(dx + dy * 0.35) || (sourceFirst ? 1 : -1);
  let best: Segment[] | undefined;
  let fewestCollisions = Infinity;

  // Outgoing and incoming leads are horizontal so neither endpoint cuts into its card.
  // Route the turn beyond the cards, keeping reverse transitions on opposite sides.
  const sides = opposite ? [direction] : [loop ? -1 : direction, loop ? 1 : -direction];
  for (const side of sides) {
    for (const scale of [1, 1.45, 2.15, 3.2]) {
      const extent = bend * scale;
      const lead = loop ? 16 : Math.max(14, Math.min(42, spacing * 0.08)) + lane * 8;
      const availableLead = forward && sameRow ? Math.min(lead, (end.x - start.x) / 3) : lead;
      const exit = {
        x: forward ? start.x + availableLead : Math.max(start.x, to.x + to.width) + lead,
        y: start.y,
      };
      const entry = {
        x: forward ? end.x - availableLead : Math.min(end.x, from.x) - lead,
        y: end.y,
      };
      const clearanceY = side < 0 ? Math.min(from.y, to.y) : Math.max(from.y + from.height, to.y + to.height);
      const turnY = clearanceY + side * extent;
      const shoulderY = clearanceY + side * extent * 0.35;
      const flare = forward
        ? Math.max(0, width * 0.42 - (end.x - start.x) * 0.18)
        : Math.min(width * 0.8, extent * 0.38);
      const outerExitX = loop ? exit.x : exit.x + (forward ? -flare : flare);
      const outerEntryX = loop ? entry.x : entry.x + (forward ? flare : -flare);
      const topRight = { x: outerExitX, y: turnY };
      const topLeft = { x: outerEntryX, y: turnY };
      const segments = lineSegments(loop
        ? [start, exit, topRight, topLeft, entry, end]
        : [start, exit, { x: exit.x, y: shoulderY }, topRight, topLeft, { x: entry.x, y: shoulderY }, entry, end]);
      const label = routeMidpoint(segments);
      let collisions = boxes.filter((box) => inside(label, box, labelClearance)).length * 6;
      for (const segment of segments) {
        if (boxes.some((box) => crosses(segment, box))) collisions++;
      }
      if (!collisions) return segments;
      if (collisions < fewestCollisions) {
        best = segments;
        fewestCollisions = collisions;
      }
    }
  }
  // With overlapping cards a handle can sit inside another card.
  return best!;
}
