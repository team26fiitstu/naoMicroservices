import { useEffect, useRef } from "react";
import {
  ConnectionHandler, EdgeHandler, EdgeHandlerConfig, GeometryChange, Graph, ImageBox,
  InternalEvent, mathUtils, Point, SelectionCellsHandler, SelectionHandler, type Cell, type CellStyle,
  type EventObject, type EventSource, type InternalMouseEvent,
} from "@maxgraph/core";
import "@maxgraph/core/css/common.css";
import { Maximize, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { BendPoint } from "@/lib/choreography";
import type { GraphCanvasProps } from "./graphCanvas";

const SIZE = { width: 176, height: 44 };
const stateKey = (id: string) => `state:${id}`;
const edgeKey = (id: string) => `transition:${id}`;
const connectIcon = new ImageBox(
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16'%3E%3Ccircle cx='8' cy='8' r='6' fill='white' stroke='%232568ef' stroke-width='2'/%3E%3C/svg%3E", 16, 16,
);

class ChoreographyEdgeHandler extends EdgeHandler {
  override mouseDown(sender: EventSource, event: InternalMouseEvent) {
    const index = this.getHandleForEvent(event);
    if (event.getEvent().button === 2) {
      if (index !== null && index > 0 && index < this.abspoints.length - 1) {
        this.removePoint(this.state, index);
        event.consume();
        return;
      }
    }
    if (index === null && !event.isConsumed() && event.getEvent().button === 0 &&
      event.getCell() === this.state.cell && this.graph.isCellBendable(this.state.cell)) {
      let distance = Number.POSITIVE_INFINITY;
      let segment = -1;
      for (let i = 0; i < this.abspoints.length - 1; i++) {
        const start = this.abspoints[i];
        const end = this.abspoints[i + 1];
        if (!start || !end) continue;
        const candidate = mathUtils.ptSegDistSq(start.x, start.y, end.x, end.y, event.getGraphX(), event.getGraphY());
        if (candidate < distance) {
          distance = candidate;
          segment = i;
        }
      }
      if (segment >= 0) {
        this.start(event.getX(), event.getY(), InternalEvent.VIRTUAL_HANDLE - segment);
        event.consume();
        return;
      }
    }
    super.mouseDown(sender, event);
  }
}

function selectionForCell(cell: Cell | null | undefined) {
  const id = cell?.getId();
  if (id?.startsWith("state:")) return { kind: "state" as const, id: id.slice(6) };
  if (id?.startsWith("transition:")) return { kind: "transition" as const, id: id.slice(11) };
  return null;
}

function fitGraph(graph: Graph) {
  const container = graph.getContainer();
  const bounds = graph.getGraphBounds();
  if (!container || !bounds.width || !bounds.height) return;
  const view = graph.getView();
  const width = bounds.width / view.scale;
  const height = bounds.height / view.scale;
  const x = bounds.x / view.scale - view.translate.x;
  const y = bounds.y / view.scale - view.translate.y;
  const scale = Math.min(1, (container.clientWidth - 64) / width, (container.clientHeight - 64) / height);
  if (scale > 0) view.scaleAndTranslate(scale, (container.clientWidth / scale - width) / 2 - x, (container.clientHeight / scale - height) / 2 - y);
}

function crossesCard(start: BendPoint, end: BendPoint, x: number, y: number) {
  let enter = 0;
  let leave = 1;
  for (const [from, to, min, max] of [
    [start.x, end.x, x, x + SIZE.width],
    [start.y, end.y, y, y + SIZE.height],
  ]) {
    if (from === to) {
      if (from <= min || from >= max) return false;
      continue;
    }
    const a = (min - from) / (to - from);
    const b = (max - from) / (to - from);
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
  }
  return enter < leave;
}

function routeBlocked(points: BendPoint[], states: GraphCanvasProps["graph"]["states"]) {
  return points.slice(1).some((end, index) => states.some(({ x, y }) => crossesCard(points[index], end, x, y)));
}

function automaticBends(start: BendPoint, end: BendPoint, states: GraphCanvasProps["graph"]["states"], lane: number, loop: boolean): BendPoint[] {
  if (!loop && lane === 0 && !routeBlocked([start, end], states)) return [];
  const direction = end.x < start.x ? -1 : 1;
  const lead = end.x > start.x ? Math.min(24, (end.x - start.x) / 3) : 24;
  let result: BendPoint[] = [];
  for (const side of loop ? [-1, 1] : [direction, -direction]) {
    const nearby = states.filter(({ x }) => x <= Math.max(start.x, end.x) + lead && x + SIZE.width >= Math.min(start.x, end.x) - lead);
    const bounds = nearby.map(({ y }) => side < 0 ? y : y + SIZE.height);
    const boundary = side < 0 ? Math.min(...bounds) : Math.max(...bounds);
    const y = boundary + side * (36 + lane * 24);
    result = [{ x: start.x + lead, y: start.y }, { x: start.x + lead, y }, { x: end.x - lead, y }, { x: end.x - lead, y: end.y }];
    if (!routeBlocked([start, ...result, end], states)) return result;
  }
  return result;
}

const pointsEqual = (a: Point[] | null, b: BendPoint[]) =>
  (a?.length ?? 0) === b.length && b.every(({ x, y }, i) => a?.[i].x === x && a[i].y === y);

function styleCell(graph: Graph, cell: Cell, style: CellStyle) {
  if (JSON.stringify(cell.getStyle()) !== JSON.stringify(style)) graph.getDataModel().setStyle(cell, style);
}

export default function MaxGraphCanvas(props: GraphCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const instance = useRef<Graph | null>(null);
  const current = useRef(props);
  const syncing = useRef(false);
  const fitCount = useRef(0);

  useEffect(() => { current.current = props; }, [props]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    EdgeHandlerConfig.virtualBendsEnabled = true;
    EdgeHandlerConfig.handleShape = "circle";
    const graph = new Graph(container);
    instance.current = graph;
    const model = graph.getDataModel();
    InternalEvent.disableContextMenu(container);
    graph.setPanning(true);
    graph.setGridEnabled(false);
    graph.setCellsResizable(false);
    graph.setCellsDisconnectable(false);
    graph.setCellsCloneable(false);
    graph.setCellsEditable(false);
    graph.setEdgeLabelsMovable(false);
    graph.setAllowDanglingEdges(false);
    graph.allowLoops = true;

    const movement = graph.getPlugin<SelectionHandler>(SelectionHandler.pluginId);
    if (movement) movement.maxLivePreview = 10;
    graph.getPlugin<SelectionCellsHandler>(SelectionCellsHandler.pluginId)
      ?.setEdgeHandlerFactoryForAllKinds((state) => new ChoreographyEdgeHandler(state));

    const connector = graph.getPlugin<ConnectionHandler>(ConnectionHandler.pluginId);
    if (connector) {
      connector.connectImage = connectIcon;
      connector.getIconPosition = (icon, state) =>
        new Point(state.x + state.width - (icon.bounds?.width ?? 16) / 2, state.y + state.height / 2 - (icon.bounds?.height ?? 16) / 2);
      connector.addListener(InternalEvent.CONNECT, (_: EventSource, event: EventObject) => {
        const edge = event.getProperty("cell") as Cell;
        const from = selectionForCell(edge.getTerminal(true));
        const to = selectionForCell(edge.getTerminal(false));
        graph.removeCells([edge]);
        if (current.current.editable && from?.kind === "state" && to?.kind === "state") {
          current.current.onConnect(from.id, to.id);
        }
      });
    }

    graph.addListener(InternalEvent.CLICK, (_: EventSource, event: EventObject) => {
      const selected = selectionForCell(event.getProperty("cell"));
      const active = current.current;
      if (active.editable) {
        container.focus({ preventScroll: true });
        active.onSelect(selected);
      } else if (active.run?.status === "waiting") {
        if (selected?.kind === "state" && selected.id !== active.run.state_id) active.onGoto(selected.id);
        if (selected?.kind === "transition") {
          const transition = active.graph.transitions.find(({ id }) => id === selected.id);
          if (transition && active.run.outgoing_transitions.some(({ id, from, to }) =>
            id === transition.id && from === transition.from && to === transition.to)) active.onSignal(selected.id);
        }
      }
    });
    graph.addListener(InternalEvent.DOUBLE_CLICK, (_: EventSource, event: EventObject) => {
      const selected = selectionForCell(event.getProperty("cell"));
      if (current.current.editable && selected?.kind === "state") current.current.onOpen(selected.id);
    });
    graph.addListener(InternalEvent.MOVE_CELLS, (_: EventSource, event: EventObject) => {
      const active = current.current;
      if (!active.editable) return;
      for (const cell of event.getProperty("cells") as Cell[]) {
        const selected = selectionForCell(cell);
        const geometry = cell.getGeometry();
        if (selected?.kind === "state" && geometry) active.onMove(selected.id, Math.round(geometry.x), Math.round(geometry.y));
      }
    });
    model.addListener(InternalEvent.CHANGE, (_: EventSource, event: EventObject) => {
      const active = current.current;
      if (syncing.current || !active.editable) return;
      const changes = event.getProperty("changes") as unknown[];
      for (const change of changes) {
        if (!(change instanceof GeometryChange)) continue;
        const selected = selectionForCell(change.cell);
        const geometry = change.cell.getGeometry();
        if (selected?.kind !== "transition" || !geometry) continue;
        const points = geometry.points ?? [];
        const old = change.previous?.points ?? [];
        if (pointsEqual(old, points)) continue;
        const source = change.cell.getTerminal(true)?.getGeometry();
        const target = change.cell.getTerminal(false)?.getGeometry();
        if (!source || !target) continue;
        const start = { x: source.x + SIZE.width, y: source.y + SIZE.height / 2 };
        const end = { x: target.x, y: target.y + SIZE.height / 2 };
        if (points.length && routeBlocked([start, ...points, end], active.graph.states)) {
          active.onRouteError();
          const restored = geometry.clone();
          restored.points = old;
          syncing.current = true;
          model.setGeometry(change.cell, restored);
          syncing.current = false;
        } else {
          active.onBendsChange(selected.id, points.map(({ x, y }) => ({ x, y })));
        }
      }
    });

    const onKey = (event: KeyboardEvent) => {
      const active = current.current;
      if (!active.editable || (event.key !== "Delete" && event.key !== "Backspace")) return;
      if (active.selection?.kind === "transition" && active.onRemoveTransition) {
        event.preventDefault();
        active.onRemoveTransition(active.selection.id);
      } else if (active.selection?.kind === "state" && active.onRequestRemoveState) {
        event.preventDefault();
        active.onRequestRemoveState(active.selection.id);
      }
    };
    container.addEventListener("keydown", onKey);
    const resize = new ResizeObserver(() => fitGraph(graph));
    resize.observe(container);
    return () => {
      container.removeEventListener("keydown", onKey);
      resize.disconnect();
      graph.destroy();
      instance.current = null;
      fitCount.current = 0;
    };
  }, []);

  const { graph: document, editable, run, selection, exercises } = props;
  const runStateId = run?.state_id;
  const runStatus = run?.status;
  const outgoing = run?.outgoing_transitions;
  useEffect(() => {
    const graph = instance.current;
    if (!graph) return;
    const model = graph.getDataModel();
    const parent = graph.getDefaultParent();
    graph.setConnectable(editable);
    graph.setCellsMovable(editable);
    graph.setCellsBendable(editable);
    graph.setCellsSelectable(editable);

    syncing.current = true;
    try {
      graph.batchUpdate(() => {
        const ids = new Set([...document.states.map(({ id }) => stateKey(id)), ...document.transitions.map(({ id }) => edgeKey(id))]);
        const removed = graph.getChildCells(parent).filter((cell) => !ids.has(cell.getId() ?? ""));
        if (removed.length) graph.removeCells(removed);

        for (const state of document.states) {
          const initial = document.initial_state === state.id;
          const active = runStateId === state.id;
          const source = exercises.get(state.exercise_id)?.source;
          const exerciseIcon = source === "video" ? "▣ " : source === "image" ? "▧ " : source ? "◇ " : "";
          const value = `${initial ? "⌂  " : ""}${exerciseIcon}${state.label}${active && runStatus === "performing" ? "  …" : ""}`;
          const style: CellStyle = {
            rounded: true, arcSize: 16, fontSize: 13,
            fillColor: "var(--card)", fontColor: "var(--foreground)",
            strokeColor: active ? "var(--success)" : initial ? "var(--info)" : "var(--border)",
            strokeWidth: active || initial ? 2 : 1,
          };
          const cell = model.getCell(stateKey(state.id));
          if (!cell) {
            graph.insertVertex({ parent, id: stateKey(state.id), position: [state.x, state.y], size: [SIZE.width, SIZE.height], value, style });
            continue;
          }
          if (cell.getValue() !== value) model.setValue(cell, value);
          styleCell(graph, cell, style);
          const geometry = cell.getGeometry();
          if (geometry && (geometry.x !== state.x || geometry.y !== state.y)) {
            const updated = geometry.clone();
            updated.x = state.x;
            updated.y = state.y;
            model.setGeometry(cell, updated);
          }
        }

        const lanes = new Map<string, number>();
        const outgoingById = new Map(outgoing?.map((edge) => [edge.id, edge]));
        for (const transition of document.transitions) {
          const source = model.getCell(stateKey(transition.from));
          const target = model.getCell(stateKey(transition.to));
          const sourceBox = source?.getGeometry();
          const targetBox = target?.getGeometry();
          if (!source || !target || !sourceBox || !targetBox) continue;
          const start = { x: sourceBox.x + SIZE.width, y: sourceBox.y + SIZE.height / 2 };
          const end = { x: targetBox.x, y: targetBox.y + SIZE.height / 2 };
          const key = JSON.stringify([transition.from, transition.to]);
          const lane = lanes.get(key) ?? 0;
          lanes.set(key, lane + 1);
          const bends = transition.bend_points?.length
            ? transition.bend_points
            : automaticBends(start, end, document.states, lane, source === target);
          const blocked = routeBlocked([start, ...bends, end], document.states);
          const outgoingEdge = outgoingById.get(transition.id);
          const next = outgoingEdge?.from === transition.from && outgoingEdge.to === transition.to;
          const style: CellStyle = {
            noEdgeStyle: true, orthogonalLoop: false,
            exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5,
            strokeColor: next ? "var(--success)" : blocked && editable ? "var(--destructive)" : "var(--foreground)",
            dashed: blocked && editable, strokeWidth: 1.8, opacity: runStateId && !next ? 35 : 100,
            endArrow: "classic", endFill: true, fontColor: "var(--foreground)", fontSize: 11,
            labelBackgroundColor: "var(--card)",
          };
          const cell = model.getCell(edgeKey(transition.id)) ?? graph.insertEdge({
            parent, id: edgeKey(transition.id), source, target, value: transition.label, style,
          });
          if (cell.getValue() !== transition.label) model.setValue(cell, transition.label);
          styleCell(graph, cell, style);
          const geometry = cell.getGeometry();
          if (geometry && !pointsEqual(geometry.points, bends)) {
            const updated = geometry.clone();
            updated.points = bends.map(({ x, y }) => new Point(x, y));
            model.setGeometry(cell, updated);
          }
        }
      });
    } finally {
      syncing.current = false;
    }

    if (document.states.length > fitCount.current) {
      fitCount.current = document.states.length;
      fitGraph(graph);
    }
  }, [document, editable, exercises, runStateId, runStatus, outgoing]);

  useEffect(() => {
    const graph = instance.current;
    if (!graph) return;
    const model = graph.getDataModel();
    const cell = selection && editable
      ? model.getCell(selection.kind === "state" ? stateKey(selection.id) : edgeKey(selection.id))
      : null;
    if (cell && !graph.isCellSelected(cell)) graph.setSelectionCell(cell);
    else if (!cell) graph.clearSelection();
  }, [selection, editable]);

  return (
    <div className="relative">
      <div
        ref={containerRef}
        tabIndex={0}
        aria-label="Graf choreografie"
        data-maxgraph-canvas
        className="relative h-[420px] min-h-96 overflow-hidden bg-card [background-image:radial-gradient(var(--border)_1px,transparent_1px)] [background-size:20px_20px] wide-screen:h-[560px]"
      />
      <div className="absolute bottom-3 left-3 flex flex-col gap-1">
        <Button size="icon" variant="outline" aria-label="Priblížiť" onClick={() => instance.current?.zoomIn()}><Plus /></Button>
        <Button size="icon" variant="outline" aria-label="Oddialiť" onClick={() => instance.current?.zoomOut()}><Minus /></Button>
        <Button size="icon" variant="outline" aria-label="Prispôsobiť graf" onClick={() => { if (instance.current) fitGraph(instance.current); }}><Maximize /></Button>
      </div>
    </div>
  );
}
