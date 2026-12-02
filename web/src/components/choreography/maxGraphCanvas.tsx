import { useEffect, useRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CellHighlight, ConnectionHandler, EdgeHandler, EdgeHandlerConfig, EllipseShape, GeometryChange, Graph, InternalEvent, Point, Rectangle,
  RectangleShape, SelectionCellsHandler, SelectionHandler, ShapeRegistry, TerminalChange, VertexHandler, type AbstractCanvas2D,
  type Cell, type CellState, type CellStyle, type EventObject, type EventSource, type InternalMouseEvent,
} from "@maxgraph/core";
import "@maxgraph/core/css/common.css";
import "./maxGraphCanvas.css";
import { Maximize, Minus, Plus } from "lucide-react";
import { EXERCISE_SOURCES } from "@/components/exercise/exerciseSources";
import type { ExerciseSource, ExerciseSummary } from "@/lib/exercises";
import { Button } from "@/components/ui/button";
import { OUTGOING_TRANSITION_LIMIT, type BendPoint, type Choreography, type GraphSelection } from "@/lib/choreography";
import type { RunSnapshot } from "@/lib/choreographyRun";
import { resolveWaypoint, routeTransition } from "./transitionRouting";

const SIZE = { width: 176, height: 44 };
const stateKey = (id: string) => `state:${id}`;
const edgeKey = (id: string) => `transition:${id}`;
const START = "choreography-start";
const START_EDGE = "choreography-start-edge";
const PORT_RADIUS = 7;
const MIN_INSERT_SEGMENT_LENGTH = 32;
const exerciseIcons = new Map(Object.entries(EXERCISE_SOURCES).map(([source, { icon: Icon, label }]) => [
  source,
  renderToStaticMarkup(<Icon className="size-3.5 shrink-0 text-muted-foreground" aria-label={label} />),
]));

type StateLabel = { text: string; source?: ExerciseSource };
const startPositionKey = (id: string) => `choreography:start-position:${id}`;

function readStartPosition(id: string): BendPoint | null {
  try {
    const position: BendPoint | null = JSON.parse(localStorage.getItem(startPositionKey(id)) ?? "null");
    return position && Number.isFinite(position.x) && Number.isFinite(position.y) ? position : null;
  } catch {
    return null;
  }
}

class StateWithConnector extends RectangleShape {
  override paintForeground(canvas: AbstractCanvas2D, x: number, y: number, width: number, height: number) {
    super.paintForeground(canvas, x, y, width, height);
    if (this.outline) return;
    canvas.setFillColor("var(--choreography-port-fill, transparent)");
    canvas.setStrokeColor("var(--info)");
    canvas.setStrokeWidth(2);
    canvas.ellipse(x + width - PORT_RADIUS, y + height / 2 - PORT_RADIUS, 2 * PORT_RADIUS, 2 * PORT_RADIUS);
    canvas.fillAndStroke();
  }
}

class TransitionHandler extends EdgeHandler {
  private waypointIndices() {
    const points = this.state.cell.getGeometry()?.points ?? [];
    const rendered = this.state.absolutePoints;
    let last = 0;
    return points.map((point) => {
      const transformed = this.state.view.transformControlPoint(this.state, point);
      const absolute = transformed && resolveWaypoint(this.graph, transformed);
      const index = rendered.findIndex((p, i) => i > last && i < rendered.length - 1 &&
        p && absolute && p.equals(absolute));
      if (index >= 0) last = index;
      return index;
    });
  }

  override createMarker() {
    const marker = super.createMarker();
    marker.validColor = "var(--info)";
    return marker;
  }

  override getSelectionColor() {
    return "var(--info)";
  }

  override isSelectionDashed() {
    return false;
  }

  override getHandleFillColor() {
    return "var(--card)";
  }

  override createHandleShape(index?: number) {
    const size = index == null ? 10 : 12;
    return new EllipseShape(new Rectangle(0, 0, size, size), "var(--card)", "var(--info)", index == null ? 1 : 2);
  }

  private hasSourcePort() {
    return selectionForCell(this.state.cell.getTerminal(true))?.kind === "state";
  }

  private canInsertOnSegment(index: number) {
    const from = this.abspoints[index];
    const to = this.abspoints[index + 1];
    const minimum = index === 0 && this.hasSourcePort()
      ? Math.max(MIN_INSERT_SEGMENT_LENGTH, 2 * (PORT_RADIUS * this.state.view.scale + 7))
      : MIN_INSERT_SEGMENT_LENGTH;
    return !!from && !!to && Math.hypot(to.x - from.x, to.y - from.y) >= minimum;
  }

  override getHandleForEvent(event: InternalMouseEvent) {
    const mouse = event.getEvent();
    const anchor = this.abspoints[0];
    // Shift moves the source of the selected transition. A regular drag from the port changes its target.
    if (mouse.shiftKey && mouse.button === 0 && this.hasSourcePort() &&
      anchor && Math.hypot(anchor.x - event.getGraphX(), anchor.y - event.getGraphY()) <=
        Math.max(8, PORT_RADIUS * this.state.view.scale)) {
      return 0;
    }
    const index = super.getHandleForEvent(event);
    return index != null && index <= InternalEvent.VIRTUAL_HANDLE &&
      !this.canInsertOnSegment(InternalEvent.VIRTUAL_HANDLE - index) ? null : index;
  }

  private setHandleVisibility(node: Element & ElementCSSInlineStyle, visible: boolean) {
    node.style.visibility = visible ? "visible" : "hidden";
    node.classList.toggle("choreography-hidden-handle", !visible);
  }

  override redrawHandles() {
    super.redrawHandles();
    const origin = this.bends[0]?.node;
    if (this.hasSourcePort() && origin) this.setHandleVisibility(origin, false);
    for (const [i, handle] of (this.virtualBends ?? []).entries()) {
      this.setHandleVisibility(handle.node, this.canInsertOnSegment(i));
    }
  }

  override redrawInnerBends(start: Point, end: Point) {
    super.redrawInnerBends(start, end);
    const indices = this.waypointIndices();
    for (let i = 1; i < this.bends.length - 1; i++) {
      const shape = this.bends[i];
      if (!shape?.node) continue;
      const before = this.abspoints[i - 1];
      const point = this.abspoints[i];
      const after = this.abspoints[i + 1];
      const manual = indices.includes(i);
      const turn = before && point && after &&
        Math.abs((point.x - before.x) * (after.y - point.y) - (point.y - before.y) * (after.x - point.x)) > 1;
      const source = this.abspoints[0];
      const overlapsPort = this.hasSourcePort() && source && point &&
        Math.hypot(point.x - source.x, point.y - source.y) < PORT_RADIUS * this.state.view.scale + 8;
      const visible = (manual || turn) && !overlapsPort;
      shape.strokeWidth = manual ? 2 : 1.5;
      this.setHandleVisibility(shape.node, !!visible);
      if (visible) shape.redraw();
    }
  }

  override updatePreviewState(
    edgeState: CellState, point: Point, terminal: CellState | null, event: InternalMouseEvent, outline = false,
  ) {
    super.updatePreviewState(edgeState, point, terminal, event, outline);
    const source = this.state.getVisibleTerminalState(true);
    if (this.isTarget && source && this.hasSourcePort()) {
      edgeState.absolutePoints = [
        new Point(source.x + source.width, source.y + source.height / 2),
        edgeState.absolutePoints.at(-1) ?? point,
      ];
    }
  }

  override getPreviewPoints(point: Point, event?: InternalMouseEvent) {
    const index = this.index;
    if (this.isSource || this.isTarget || index == null || this.isLabel) {
      return super.getPreviewPoints(point, event);
    }
    const points = [...(this.state.cell.getGeometry()?.points ?? [])];
    const indices = this.waypointIndices();
    const bend = this.convertPoint(point.clone(), false);
    const waypoint = indices.indexOf(index);
    if (waypoint >= 0) {
      points[waypoint] = bend;
    } else {
      const segment = index <= InternalEvent.VIRTUAL_HANDLE ? InternalEvent.VIRTUAL_HANDLE - index : index;
      points.splice(indices.filter((i) => i > 0 && i <= segment).length, 0, bend);
    }
    return points;
  }

  override mouseDown(sender: EventSource, event: InternalMouseEvent) {
    if (event.getEvent().button === 2) {
      const index = this.getHandleForEvent(event);
      if (index != null && this.waypointIndices().includes(index)) {
        this.removePoint(this.state, index);
        event.consume();
      }
      return;
    }
    super.mouseDown(sender, event);
    if (this.index === 0 && this.hasSourcePort()) this.snapPoint = null;
  }

  override removePoint(state: CellState, index: number) {
    const waypoint = this.waypointIndices().indexOf(index);
    const geometry = state.cell.getGeometry();
    if (waypoint < 0 || !geometry?.points) return;
    const updated = geometry.clone();
    updated.points?.splice(waypoint, 1);
    this.graph.getDataModel().setGeometry(state.cell, updated);
  }
}

class StateHandler extends VertexHandler {
  override createSelectionShape(bounds: Rectangle) {
    const style = this.state.style;
    const shape = super.createSelectionShape(bounds);
    shape.style = style;
    shape.isRounded = style.rounded ?? false;
    return shape;
  }

  override getSelectionColor() {
    return this.state.cell.getId() === START ? "none" : "var(--info)";
  }

  override getSelectionStrokeWidth() {
    return 2.5;
  }

  override isSelectionDashed() {
    return false;
  }
}

function selectionForCell(cell: Cell | null | undefined) {
  const id = cell?.getId();
  if (id?.startsWith("state:")) return { kind: "state" as const, id: id.slice(6) };
  if (id?.startsWith("transition:")) return { kind: "transition" as const, id: id.slice(11) };
  return null;
}

const isRoutedArrow = (cell: Cell) =>
  cell.getId() === START_EDGE || selectionForCell(cell)?.kind === "transition";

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

const pointsEqual = (a: Point[] | null, b: BendPoint[]) =>
  (a?.length ?? 0) === b.length && b.every(({ x, y }, i) => a?.[i].x === x && a[i].y === y);

function styleCell(graph: Graph, cell: Cell, style: CellStyle) {
  if (JSON.stringify(cell.getStyle()) !== JSON.stringify(style)) graph.getDataModel().setStyle(cell, style);
}

type Props = {
  graph: Choreography;
  exercises: Map<string, ExerciseSummary>;
  selection: GraphSelection;
  editable: boolean;
  onSelect: (selection: GraphSelection) => void;
  onConnect: (from: string, to: string) => void;
  onConnectionError: (message: string) => void;
  onRequestRemoveState?: (id: string) => void;
  onRemoveTransition?: (id: string) => void;
  onBendsChange: (id: string, bends: BendPoint[]) => void;
  onMove: (stateId: string, x: number, y: number) => void;
  onOpen: (stateId: string) => void;
  // running choreography, graph then only controls run
  run: RunSnapshot | null;
  onSignal: (transitionId: string) => void;
  onGoto: (stateId: string) => void;

  onReconnect: (id: string, from: string, to: string) => void;
  onSetInitial: (id: string) => void;
};

export default function MaxGraphCanvas(props: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const instance = useRef<Graph | null>(null);
  const current = useRef(props);
  const syncing = useRef(false);
  const fitCount = useRef(0);
  const startPosition = useRef<{ id: string; point: BendPoint | null } | null>(null);

  useEffect(() => { current.current = props; }, [props]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    EdgeHandlerConfig.virtualBendsEnabled = true;
    EdgeHandlerConfig.virtualBendOpacity = 100;
    ShapeRegistry.add("choreography-state", StateWithConnector);
    const graph = new Graph(container);
    instance.current = graph;
    const model = graph.getDataModel();
    const selectionModel = graph.getSelectionModel();
    selectionModel.setSingleSelection(true);
    graph.isToggleEvent = () => false;
    selectionModel.addListener(InternalEvent.CHANGE, () => {
      if (current.current.editable) current.current.onSelect(selectionForCell(graph.getSelectionCell()));
    });
    const view = graph.getView();
    const nativeEdgeStyle = view.getEdgeStyle.bind(view);
    const route = routeTransition(graph);
    view.getEdgeStyle = (edge, points, source, target) =>
      isRoutedArrow(edge.cell) && source && target
        ? route
        : nativeEdgeStyle(edge, points, source, target);
    const nativeLabelOffset = view.updateEdgeLabelOffset.bind(view);
    view.updateEdgeLabelOffset = (edge) => {
      nativeLabelOffset(edge);
      if (selectionForCell(edge.cell)?.kind !== "transition") return;
      const { x, y } = edge.absoluteOffset;
      const scale = view.scale;
      const halfWidth = Math.min(96, 12 + String(edge.cell.getValue()).length * 3.5) * scale;
      const halfHeight = 12 * scale;
      const cards = graph.getChildVertices(graph.getDefaultParent()).map((cell) => view.getState(cell));
      for (const shift of [-17, 17, -34, 34, 0]) {
        const candidate = y + shift * scale;
        if (cards.every((card) => !card ||
          x + halfWidth <= card.x || x - halfWidth >= card.x + card.width ||
          candidate + halfHeight <= card.y || candidate - halfHeight >= card.y + card.height)) {
          edge.absoluteOffset.y = candidate;
          break;
        }
      }
    };
    const handlers = graph.getPlugin<SelectionCellsHandler>(SelectionCellsHandler.pluginId);
    handlers?.setEdgeHandlerFactoryForAllKinds((state) => new TransitionHandler(state));
    handlers?.setVertexHandlerFactory((state) => new StateHandler(state));
    const hover = new CellHighlight(graph, "var(--muted-foreground)", 1.5, false);
    hover.opacity = 65;
    hover.spacing = 0;
    const clearHover = () => hover.hide();
    graph.addMouseListener({
      mouseDown: clearHover,
      mouseUp: clearHover,
      mouseMove: (_sender, event) => {
        const state = event.getState();
        const cell = state?.cell;
        if (current.current.editable && !graph.isMouseDown && cell?.isVertex() && cell.getId() !== START && !graph.isCellSelected(cell)) {
          hover.highlight(state);
          hover.shape?.node?.classList.add("choreography-hover-outline");
        } else {
          clearHover();
        }
      },
    });
    container.addEventListener("pointerleave", clearHover);

    const invalidateRoutes = () => {
      for (const edge of graph.getChildEdges(graph.getDefaultParent())) {
        if (isRoutedArrow(edge)) {
          view.invalidate(edge, false, false);
        }
      }
    };
    const zoomAt = (factor: number, x: number, y: number) => {
      const old = view.scale;
      const scale = Math.max(0.2, Math.min(3, old * factor));
      const bounds = container.getBoundingClientRect();
      view.scaleAndTranslate(
        scale,
        view.translate.x + (x - bounds.left) * (1 / scale - 1 / old),
        view.translate.y + (y - bounds.top) * (1 / scale - 1 / old),
      );
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? container.clientHeight : 1);
      zoomAt(Math.exp(-delta * (event.ctrlKey ? 0.008 : 0.0025)), event.clientX, event.clientY);
    };
    let gestureScale = 1;
    const onGestureStart = (event: Event) => {
      event.preventDefault();
      gestureScale = 1;
    };
    const onGestureChange = (event: Event) => {
      event.preventDefault();
      const gesture = event as MouseEvent & { scale: number };
      if (gesture.scale > 0) {
        zoomAt(gesture.scale / gestureScale, gesture.clientX, gesture.clientY);
        gestureScale = gesture.scale;
      }
    };
    container.addEventListener("wheel", onWheel, { passive: false });
    container.addEventListener("gesturestart", onGestureStart);
    container.addEventListener("gesturechange", onGestureChange);
    InternalEvent.disableContextMenu(container);
    graph.setPanning(true);
    graph.keepEdgesInBackground = true;
    graph.setGridEnabled(false);
    graph.setCellsResizable(false);
    graph.isResetEdgesOnConnect = () => false;
    graph.setDisconnectOnMove(false);
    const validSource = graph.isValidSource.bind(graph);
    const validTarget = graph.isValidTarget.bind(graph);
    graph.isValidSource = (cell) => (cell?.getId() === START || selectionForCell(cell)?.kind === "state") && validSource(cell);
    graph.isValidTarget = (cell) => selectionForCell(cell)?.kind === "state" && validTarget(cell);
    const nativeValidation = graph.getEdgeValidationError.bind(graph);
    graph.getEdgeValidationError = (edge, source, target) => {
      const error = nativeValidation(edge, source, target);
      if (error !== null || !edge || !source || !target || selectionForCell(source)?.kind !== "state" ||
        edge.getTerminal(true) === source) return error;
      return source.getEdges(false, true, true).some((other) => selectionForCell(other)?.kind === "transition")
        ? OUTGOING_TRANSITION_LIMIT
        : null;
    };
    graph.validationAlert = (message) => current.current.onConnectionError(message);
    const disconnectable = graph.isCellDisconnectable.bind(graph);
    graph.isCellDisconnectable = (cell, terminal, source) =>
      !(source && cell.getId() === START_EDGE) && disconnectable(cell, terminal, source);
    graph.setCellsCloneable(false);
    graph.setCellsEditable(false);
    graph.setEdgeLabelsMovable(false);
    const plainLabel = graph.getLabel.bind(graph);
    graph.isHtmlLabel = (cell) => selectionForCell(cell) !== null;
    graph.getLabel = (cell) => {
      const kind = selectionForCell(cell)?.kind;
      if (!kind || !cell) return plainLabel(cell);
      const label = container.ownerDocument.createElement("span");
      if (kind === "state") {
        const value = cell.getValue() as StateLabel;
        const text = container.ownerDocument.createElement("span");
        text.className = "truncate";
        text.textContent = value.text;
        label.className = "inline-flex max-w-[148px] items-center gap-1.5 align-middle font-medium text-foreground";
        if (value.source) label.innerHTML = exerciseIcons.get(value.source) ?? "";
        label.append(text);
      } else {
        label.className = "inline-block max-w-48 truncate rounded-full border border-border bg-card px-2.5 py-0.5 align-middle font-medium text-foreground shadow-sm";
        label.textContent = plainLabel(cell);
      }
      return label.outerHTML;
    };
    graph.setAllowDanglingEdges(false);
    graph.allowLoops = true;

    const movement = graph.getPlugin<SelectionHandler>(SelectionHandler.pluginId);
    if (movement) {
      movement.maxLivePreview = 10;
      const preview = movement.updateLivePreview.bind(movement);
      movement.updateLivePreview = (dx, dy) => {
        invalidateRoutes();
        preview(dx, dy);
      };
    }

    const connector = graph.getPlugin<ConnectionHandler>(ConnectionHandler.pluginId);
    if (connector) {
      connector.select = false;
      connector.marker.validColor = "var(--info)";
      const markerColor = connector.marker.getMarkerColor.bind(connector.marker);
      connector.marker.getMarkerColor = (event, state, valid) =>
        connector.isConnecting() ? markerColor(event, state, valid) : "none";
      connector.getSourcePerimeterPoint = (state) => new Point(state.x + state.width, state.y + state.height / 2);
      connector.isStartEvent = (event) => {
        const state = event.getState();
        if (!state || selectionForCell(state.cell)?.kind !== "state" || event.getEvent().button !== 0) return false;
        const scale = graph.getView().scale;
        const x = state.x + state.width;
        const y = state.y + state.height / 2;
        if (Math.hypot(event.getGraphX() - x, event.getGraphY() - y) > Math.max(8, PORT_RADIUS * scale)) return false;
        connector.previous = state;
        return true;
      };
      connector.addListener(InternalEvent.CONNECT, (_: EventSource, event: EventObject) => {
        const edge = event.getProperty("cell") as Cell;
        const from = selectionForCell(edge.getTerminal(true));
        const to = selectionForCell(edge.getTerminal(false));
        graph.removeCells([edge]);
        const active = current.current;
        if (!active.editable || from?.kind !== "state" || to?.kind !== "state") return;
        const existing = active.graph.transitions.find((transition) => transition.from === from.id);
        if (existing) {
          if (existing.to !== to.id) active.onReconnect(existing.id, from.id, to.id);
          graph.setSelectionCell(model.getCell(edgeKey(existing.id)));
        } else {
          active.onConnect(from.id, to.id);
        }
      });
    }

    graph.addListener(InternalEvent.CLICK, (_: EventSource, event: EventObject) => {
      const cell = event.getProperty("cell") as Cell | null;
      const selected = selectionForCell(cell);
      const active = current.current;
      if (active.editable) {
        container.focus({ preventScroll: true });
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
      invalidateRoutes();
      for (const cell of event.getProperty("cells") as Cell[]) {
        const selected = selectionForCell(cell);
        const geometry = cell.getGeometry();
        if (!geometry) continue;
        if (cell.getId() === START) {
          const point = { x: geometry.x, y: geometry.y };
          const { id } = active.graph;
          startPosition.current = { id, point };
          try {
            localStorage.setItem(startPositionKey(id), JSON.stringify(point));
          } catch {
            // The marker remains movable when browser storage is disabled.
          }
        } else if (selected?.kind === "state") {
          active.onMove(selected.id, Math.round(geometry.x), Math.round(geometry.y));
        }
      }
    });
    model.addListener(InternalEvent.CHANGE, (_: EventSource, event: EventObject) => {
      const active = current.current;
      if (syncing.current || !active.editable) return;
      const changes = event.getProperty("changes") as unknown[];
      const reconnected = new Set(changes.filter((change) => change instanceof TerminalChange).map((change) => change.cell));
      for (const edge of reconnected) {
        const from = selectionForCell(edge.getTerminal(true));
        const to = selectionForCell(edge.getTerminal(false));
        if (to?.kind !== "state") continue;
        if (edge.getId() === START_EDGE) {
          if (to.id !== active.graph.initial_state) active.onSetInitial(to.id);
          continue;
        }
        const selected = selectionForCell(edge);
        const saved = active.graph.transitions.find(({ id }) => id === selected?.id);
        if (saved && from?.kind === "state" && (saved.from !== from.id || saved.to !== to.id)) {
          active.onReconnect(saved.id, from.id, to.id);
        }
      }
      for (const change of changes) {
        if (!(change instanceof GeometryChange) || reconnected.has(change.cell)) continue;
        const selected = selectionForCell(change.cell);
        const geometry = change.cell.getGeometry();
        if (selected?.kind !== "transition" || !geometry) continue;
        const points = geometry.points ?? [];
        if (!pointsEqual(change.previous?.points ?? [], points)) {
          active.onBendsChange(selected.id, points.map(({ x, y }) => ({ x, y })));
        }
      }
    });

    const onKey = (event: KeyboardEvent) => {
      const active = current.current;
      if (!active.editable) return;
      if (event.key === "Escape" && graph.getSelectionCount() > 0) {
        graph.clearSelection();
        event.preventDefault();
        return;
      }
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      const selected = selectionForCell(graph.getSelectionCell());
      if (selected?.kind === "transition" && active.onRemoveTransition) {
        event.preventDefault();
        active.onRemoveTransition(selected.id);
      } else if (selected?.kind === "state" && active.onRequestRemoveState) {
        event.preventDefault();
        active.onRequestRemoveState(selected.id);
      }
    };
    container.addEventListener("keydown", onKey);
    const resize = new ResizeObserver(() => fitGraph(graph));
    resize.observe(container);
    return () => {
      hover.destroy();
      container.removeEventListener("pointerleave", clearHover);
      container.removeEventListener("keydown", onKey);
      container.removeEventListener("wheel", onWheel);
      container.removeEventListener("gesturestart", onGestureStart);
      container.removeEventListener("gesturechange", onGestureChange);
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
    graph.setCellsDisconnectable(editable);

    syncing.current = true;
    try {
      graph.batchUpdate(() => {
        const ids = new Set([...document.states.map(({ id }) => stateKey(id)), ...document.transitions.map(({ id }) => edgeKey(id))]);
        const initial = document.states.find(({ id }) => id === document.initial_state);
        if (initial) {
          ids.add(START);
          ids.add(START_EDGE);
        }
        const removed = graph.getChildCells(parent).filter((cell) => !ids.has(cell.getId() ?? ""));
        if (removed.length) graph.removeCells(removed);

        for (const state of document.states) {
          const active = runStateId === state.id;
          const source = exercises.get(state.exercise_id)?.source;
          const value: StateLabel = { source, text: `${state.label}${active && runStatus === "performing" ? "  …" : ""}` };
          const style: CellStyle = {
            shape: editable ? "choreography-state" : "rectangle", rounded: true, arcSize: 16, fontSize: 13,
            align: "left", spacingLeft: 12,
            fillColor: "var(--card)", fontColor: "var(--foreground)",
            strokeColor: active ? "var(--info)" : "var(--border)",
            strokeWidth: active ? 2 : 1,
          };
          const cell = model.getCell(stateKey(state.id));
          if (!cell) {
            graph.insertVertex({ parent, id: stateKey(state.id), position: [state.x, state.y], size: [SIZE.width, SIZE.height], value, style });
            continue;
          }
          const previous = cell.getValue() as StateLabel;
          if (previous.text !== value.text || previous.source !== value.source) model.setValue(cell, value);
          styleCell(graph, cell, style);
          const geometry = cell.getGeometry();
          if (geometry && (geometry.x !== state.x || geometry.y !== state.y)) {
            const updated = geometry.clone();
            updated.x = state.x;
            updated.y = state.y;
            model.setGeometry(cell, updated);
          }
        }

        if (initial) {
          const target = model.getCell(stateKey(initial.id));
          const diameter = 54;
          if (startPosition.current?.id !== document.id) {
            startPosition.current = { id: document.id, point: readStartPosition(document.id) };
          }
          const placed = startPosition.current.point;
          let x = placed?.x ?? initial.x - 100;
          const y = placed?.y ?? initial.y + (SIZE.height - diameter) / 2;
          if (!placed) {
            const row = document.states.filter((state) => state.y < y + diameter && state.y + SIZE.height > y);
            for (const state of row.sort((a, b) => b.x - a.x)) {
              if (state.x < x + diameter && state.x + SIZE.width > x) x = state.x - diameter - 20;
            }
          }
          const start = model.getCell(START) ?? graph.insertVertex({
            parent, id: START, value: "Start", position: [x, y], size: [diameter, diameter],
            style: { shape: "ellipse", perimeter: "ellipsePerimeter", fillColor: "var(--card)", fontColor: "var(--foreground)", strokeColor: "var(--choreography-start)", strokeWidth: 2 },
          });
          const geometry = start.getGeometry();
          if (geometry && (geometry.x !== x || geometry.y !== y)) {
            const updated = geometry.clone();
            updated.x = x;
            updated.y = y;
            model.setGeometry(start, updated);
          }
          if (target) {
            const style: CellStyle = { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5, movable: false, bendable: false, endArrow: "classic", strokeColor: "var(--choreography-start)", strokeWidth: 2 };
            const arrow = model.getCell(START_EDGE) ?? graph.insertEdge({ parent, id: START_EDGE, source: start, target, style });
            if (arrow.getTerminal(false) !== target) model.setTerminal(arrow, target, false);
            styleCell(graph, arrow, style);
          }
        }

        const outgoingById = new Map(outgoing?.map((edge) => [edge.id, edge]));
        for (const transition of document.transitions) {
          const source = model.getCell(stateKey(transition.from));
          const target = model.getCell(stateKey(transition.to));
          if (!source || !target) continue;
          const bends = transition.bend_points ?? [];
          const outgoingEdge = outgoingById.get(transition.id);
          const next = outgoingEdge?.from === transition.from && outgoingEdge.to === transition.to;
          const style: CellStyle = {
            exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5,
            movable: false,
            strokeColor: next ? "var(--info)" : "var(--foreground)",
            strokeWidth: 1.8, opacity: runStateId && !next ? 35 : 100,
            endArrow: "classic", endFill: true, fontColor: "var(--foreground)", fontSize: 13,
          };
          const cell = model.getCell(edgeKey(transition.id)) ?? graph.insertEdge({
            parent, id: edgeKey(transition.id), source, target, value: transition.label, style,
          });
          if (cell.getTerminal(true) !== source) model.setTerminal(cell, source, true);
          if (cell.getTerminal(false) !== target) model.setTerminal(cell, target, false);
          if (cell.getValue() !== transition.label) model.setValue(cell, transition.label);
          styleCell(graph, cell, style);
          const geometry = cell.getGeometry();
          graph.getView().invalidate(cell, false, false);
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
    else if (!cell && (!editable || selectionForCell(graph.getSelectionCell()))) graph.clearSelection();
  }, [selection, editable]);

  return (
    <div className="relative">
      <div
        ref={containerRef}
        tabIndex={0}
        aria-label="Graf choreografie"
        data-maxgraph-canvas
        className="relative [--choreography-start:#a15c08] dark:[--choreography-start:#f2b34d] h-[420px] min-h-96 overflow-hidden bg-card [background-image:radial-gradient(var(--border)_1px,transparent_1px)] [background-size:20px_20px] wide-screen:h-[560px]"
      />
      <div className="absolute bottom-3 left-3 flex flex-col gap-1">
        <Button size="icon" variant="outline" aria-label="Priblížiť" onClick={() => instance.current?.zoomIn()}><Plus /></Button>
        <Button size="icon" variant="outline" aria-label="Oddialiť" onClick={() => instance.current?.zoomOut()}><Minus /></Button>
        <Button size="icon" variant="outline" aria-label="Prispôsobiť graf" onClick={() => { if (instance.current) fitGraph(instance.current); }}><Maximize /></Button>
      </div>
    </div>
  );
}
