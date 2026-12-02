import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Background, BackgroundVariant, ControlButton, Controls, getViewportForBounds, ReactFlow, useNodesState, type ReactFlowInstance } from "@xyflow/react";
import { Maximize } from "lucide-react";
import "@xyflow/react/dist/style.css";
import { StateNode, type StateFlowNode } from "@/components/choreography/stateNode";
import { TransitionEdge, type EdgeMarkers, type TransitionFlowEdge } from "@/components/choreography/transitionEdge";
import type { BendPoint, Choreography, GraphSelection } from "@/lib/choreography";
import type { RunSnapshot } from "@/lib/choreographyRun";
import type { ExerciseSummary } from "@/lib/exercises";

const nodeTypes = { state: StateNode };
const edgeTypes = { transition: TransitionEdge };
const MIN_ZOOM = 0.05;
const DELETE_KEYS = ["Delete", "Backspace"];

export type GraphCanvasProps = {
  graph: Choreography;
  exercises: Map<string, ExerciseSummary>;
  selection: GraphSelection;
  editable: boolean;
  onRouteError: () => void;
  onSelect: (selection: GraphSelection) => void;
  onConnect: (from: string, to: string) => void;
  onRequestRemoveState?: (id: string) => void;
  onRemoveTransition?: (id: string) => void;
  onBendsChange: (id: string, bends: BendPoint[]) => void;
  onMove: (stateId: string, x: number, y: number) => void;
  onOpen: (stateId: string) => void;
  // running choreography, graph then only controls run
  run: RunSnapshot | null;
  onSignal: (transitionId: string) => void;
  onGoto: (stateId: string) => void;
};

// graph on React Flow, positions saved when drag ends
export function GraphCanvas({ graph, exercises, selection, editable, onRouteError, onSelect, onConnect, onRequestRemoveState, onRemoveTransition, onBendsChange, onMove, onOpen, run, onSignal, onGoto }: GraphCanvasProps) {
  // only parts graph draws, so polled run without changes does not rebuild nodes and edges
  const runState = run?.state_id;
  const runStatus = run?.status;
  const outgoing = run?.outgoing_transitions;
  // marker ids go into url(#...), keep only safe characters
  const id = useId().replace(/[^\w-]/g, "");
  const markers = useMemo<EdgeMarkers>(() => ({ plain: `${id}-arrow`, selected: `${id}-arrow-selected`, next: `${id}-arrow-next` }), [id]);

  // local copy so nodes follow pointer while dragging, reset from graph after each save
  const [nodes, setNodes, onNodesChange] = useNodesState<StateFlowNode>([]);
  useEffect(() => {
    setNodes(graph.states.map((s) => ({
      id: s.id,
      type: "state",
      deletable: s.id !== graph.initial_state,
      position: { x: s.x, y: s.y },
      data: {
        label: s.label,
        initial: s.id === graph.initial_state,
        source: exercises.get(s.exercise_id)?.source,
        run: runState === s.id ? (runStatus === "performing" ? "performing" : "waiting") : undefined,
      },
      selected: editable && selection?.kind === "state" && selection.id === s.id,
    })));
  }, [graph, exercises, selection, editable, runState, runStatus, setNodes]);

  const canvas = useRef<HTMLDivElement>(null);
  const [flow, setFlow] = useState<ReactFlowInstance<StateFlowNode, TransitionFlowEdge> | null>(null);
  const fitContent = useCallback((onlyIfClipped: boolean) => {
    const element = canvas.current;
    if (!element || !flow) return;
    const frame = element.getBoundingClientRect();
    const content = [...element.querySelectorAll(".react-flow__node, .react-flow__edge-path, [data-transition-label], [data-transition-bend]")]
      .map((item) => item.getBoundingClientRect())
      .filter((rect) => rect.width || rect.height);
    if (!frame.width || !frame.height || !content.length) return;

    const left = Math.min(...content.map((rect) => rect.left));
    const top = Math.min(...content.map((rect) => rect.top));
    const right = Math.max(...content.map((rect) => rect.right));
    const bottom = Math.max(...content.map((rect) => rect.bottom));
    const gap = 12;
    if (onlyIfClipped && left >= frame.left + gap && top >= frame.top + gap &&
        right <= frame.right - gap && bottom <= frame.bottom - gap) return;

    const start = flow.screenToFlowPosition({ x: left, y: top }, { snapToGrid: false });
    const end = flow.screenToFlowPosition({ x: right, y: bottom }, { snapToGrid: false });
    const bounds = { ...start, width: end.x - start.x, height: end.y - start.y };
    void flow.setViewport(getViewportForBounds(bounds, frame.width, frame.height, MIN_ZOOM, 1, 0.24));
  }, [flow]);

  // React Flow's default fit only accounts for nodes. Wait for measurements
  // before fitting the rendered paths and labels as well.
  const fitted = useRef<{ nodes: number; edges: number } | null>(null);
  useEffect(() => {
    if (!flow || nodes.length !== graph.states.length || !nodes.length ||
        nodes.some((node) => !flow.getInternalNode(node.id)?.measured.width)) return;
    const counts = { nodes: nodes.length, edges: graph.transitions.length };
    const previous = fitted.current;
    if (previous?.nodes === counts.nodes && previous.edges === counts.edges) return;
    const frame = requestAnimationFrame(() => {
      fitContent(previous !== null);
      fitted.current = counts;
    });
    return () => cancelAnimationFrame(frame);
  }, [fitContent, flow, nodes, graph.states.length, graph.transitions.length]);

  const edges = useMemo<TransitionFlowEdge[]>(() => {
    // Give parallel transitions separate paths so each can be selected.
    const groups = new Map<string, string[]>();
    const key = (from: string, to: string) => JSON.stringify([from, to]);
    for (const { id, from, to } of graph.transitions) {
      const groupKey = key(from, to);
      const group = groups.get(groupKey);
      if (group) group.push(id);
      else groups.set(groupKey, [id]);
    }

    const outgoingById = new Map(outgoing?.map((edge) => [edge.id, edge]));
    return graph.transitions.map((t) => {
      const group = groups.get(key(t.from, t.to))!;
      const index = group.indexOf(t.id);
      const opposite = groups.has(key(t.to, t.from));
      const activeTransition = outgoingById.get(t.id);
      const matchesRun = activeTransition?.from === t.from && activeTransition.to === t.to;
      return {
        id: t.id,
        source: t.from,
        target: t.to,
        type: "transition",
        selected: editable && selection?.kind === "transition" && selection.id === t.id,
        data: {
          label: t.label,
          bends: t.bend_points,
          onBendsChange,
          onRouteError,
          lane: index,
          opposite: t.from !== t.to && opposite,
          markers,
          run: runState ? (matchesRun ? "next" : "dimmed") : undefined,
        },
      };
    });
  }, [graph, selection, editable, runState, outgoing, markers, onBendsChange, onRouteError]);

  // during run node click moves state without content, next transition click sends signal
  const waiting = runStatus === "waiting";

  return (
    <div ref={canvas} className="h-[420px] fill-screen:h-auto fill-screen:min-h-[420px] fill-screen:flex-1 wide-screen:h-[560px]">
      <svg className="absolute h-0 w-0">
        <defs>
          {[[markers.plain, "fill-foreground"], [markers.selected, "fill-info"], [markers.next, "fill-success"]].flatMap(([markerId, fill]) => [false, true].map((compact) => {
            const id = compact ? `${markerId}-compact` : markerId;
            return (
              <marker key={id} id={id} viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight={compact ? 6 : 5}
                markerUnits={compact ? "userSpaceOnUse" : "strokeWidth"} orient="auto">
                <path d="M0 0 L10 5 L0 10 z" className={fill} />
              </marker>
            );
          }))}
        </defs>
      </svg>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStop={(_, node) => {
          if (!editable) return;
          onMove(node.id, Math.round(node.position.x), Math.round(node.position.y));
          requestAnimationFrame(() => fitContent(true));
        }}
        onNodeClick={(_, node) => {
          if (editable) onSelect({ kind: "state", id: node.id });
          else if (waiting && node.id !== runState) onGoto(node.id);
        }}
        onNodeDoubleClick={(_, node) => { if (editable) onOpen(node.id); }}
        onEdgeClick={(_, edge) => {
          if (editable) onSelect({ kind: "transition", id: edge.id });
          else if (waiting && edge.data?.run === "next") onSignal(edge.id);
        }}
        onPaneClick={() => { if (editable) onSelect(null); }}
        nodesDraggable={editable}
        elementsSelectable={editable}
        nodesConnectable={editable}
        onConnect={({ source, target }) => { if (editable) onConnect(source, target); }}
        deleteKeyCode={editable && onRemoveTransition ? DELETE_KEYS : null}
        onBeforeDelete={async ({ nodes: selectedNodes, edges: selectedEdges }) => {
          if (editable && selection?.kind === "state" && selectedNodes.some((node) => node.id === selection.id)) {
            onRequestRemoveState?.(selection.id);
          } else if (editable && selection?.kind === "transition" && selectedEdges.some((edge) => edge.id === selection.id)) {
            onRemoveTransition?.(selection.id);
          }
          // Keep the controlled graph intact until the editor handles the removal.
          return false;
        }}
        zoomOnDoubleClick={false}
        minZoom={MIN_ZOOM}
        maxZoom={2}
        onInit={setFlow}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
        <Controls showInteractive={false} showFitView={false}>
          <ControlButton onClick={() => fitContent(false)} aria-label="Prispôsobiť graf" title="Prispôsobiť graf">
            <Maximize />
          </ControlButton>
        </Controls>
      </ReactFlow>
    </div>
  );
}
