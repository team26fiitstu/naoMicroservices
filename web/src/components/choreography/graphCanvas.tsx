import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Background, BackgroundVariant, Controls, ReactFlow, useNodesState, type ReactFlowInstance } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { StateNode, type StateFlowNode } from "@/components/choreography/stateNode";
import { TransitionEdge, type EdgeMarkers, type TransitionFlowEdge } from "@/components/choreography/transitionEdge";
import { laneBends, type Choreography, type GraphSelection } from "@/lib/choreography";
import type { RunSnapshot } from "@/lib/choreographyRun";
import type { ExerciseSummary } from "@/lib/exercises";

const nodeTypes = { state: StateNode };
const edgeTypes = { transition: TransitionEdge };
const FIT_VIEW = { padding: 0.25, maxZoom: 1 };

type Props = {
  graph: Choreography;
  exercises: Map<string, ExerciseSummary>;
  selection: GraphSelection;
  onSelect: (selection: GraphSelection) => void;
  onConnect: (from: string, to: string) => void;
  onMove: (stateId: string, x: number, y: number) => void;
  onOpen: (stateId: string) => void;
  // running choreography, graph then only controls run
  run: RunSnapshot | null;
  onSignal: (transitionId: string) => void;
  onGoto: (stateId: string) => void;
};

// graph on React Flow, positions saved when drag ends, transition drawn from state dot onto another or same state
export function GraphCanvas({ graph, exercises, selection, onSelect, onConnect, onMove, onOpen, run, onSignal, onGoto }: Props) {
  // only parts graph draws, so polled run without changes does not rebuild nodes and edges
  const runState = run?.state_id;
  const runStatus = run?.status;
  // marker ids go into url(#...), keep only safe characters
  const id = useId().replace(/[^\w-]/g, "");
  const markers = useMemo<EdgeMarkers>(() => ({ plain: `${id}-arrow`, selected: `${id}-arrow-selected`, next: `${id}-arrow-next` }), [id]);

  // local copy so nodes follow pointer while dragging, reset from graph after each save
  const [nodes, setNodes, onNodesChange] = useNodesState<StateFlowNode>([]);
  useEffect(() => {
    setNodes(graph.states.map((s) => ({
      id: s.id,
      type: "state",
      position: { x: s.x, y: s.y },
      data: {
        label: s.label,
        initial: s.id === graph.initial_state,
        source: s.exercise_id ? exercises.get(s.exercise_id)?.source : undefined,
        pose: !!s.pose,
        voiceLine: !!s.voice_line,
        running: !!runState,
        run: runState === s.id ? (runStatus === "performing" ? "performing" : "waiting") : undefined,
      },
      selected: !runState && selection?.kind === "state" && selection.id === s.id,
    })));
  }, [graph, exercises, selection, runState, runStatus, setNodes]);

  // added state may be outside view, fit graph again once it is drawn
  const [flow, setFlow] = useState<ReactFlowInstance<StateFlowNode, TransitionFlowEdge> | null>(null);
  const stateCount = useRef(graph.states.length);
  useEffect(() => {
    const added = graph.states.length > stateCount.current;
    stateCount.current = graph.states.length;
    if (!added || !flow) return;
    const frame = requestAnimationFrame(() => flow.fitView({ ...FIT_VIEW, duration: 300 }));
    return () => cancelAnimationFrame(frame);
  }, [graph.states.length, flow]);

  // during run node click moves state without content, next transition click sends signal
  const waiting = runStatus === "waiting";

  // line and label of transition click the same, latest handler kept in ref so edges are not rebuilt on every render
  const clickTransitionRef = useRef<(transitionId: string) => void>(() => {});
  useEffect(() => {
    clickTransitionRef.current = (transitionId) => {
      if (!run) onSelect({ kind: "transition", id: transitionId });
      else if (waiting && graph.transitions.find((t) => t.id === transitionId)?.from === runState) onSignal(transitionId);
    };
  });
  const clickTransition = useCallback((transitionId: string) => clickTransitionRef.current(transitionId), []);

  // drag ending on own node (loop) fires click on that node right after, it must not take selection from new transition
  const connectionEnded = useRef(false);

  const edges = useMemo<TransitionFlowEdge[]>(() => {
    const bends = laneBends(graph.transitions);
    return graph.transitions.map((t) => ({
      id: t.id,
      source: t.from,
      target: t.to,
      type: "transition",
      selected: !runState && selection?.kind === "transition" && selection.id === t.id,
      data: {
        label: t.label,
        bend: bends.get(t.id) ?? 0,
        markers,
        run: runState ? (t.from === runState ? "next" : "dimmed") : undefined,
        onLabelClick: clickTransition,
      },
    }));
  }, [graph, selection, runState, markers, clickTransition]);

  return (
    <div className="h-[420px] fill-screen:h-auto fill-screen:min-h-[420px] fill-screen:flex-1 wide-screen:h-[560px]">
      <svg className="absolute h-0 w-0">
        <defs>
          {[[markers.plain, "fill-muted-foreground"], [markers.selected, "fill-info"], [markers.next, "fill-success"]].map(([markerId, fill]) => (
            <marker key={markerId} id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0 L10 5 L0 10 z" className={fill} />
            </marker>
          ))}
        </defs>
      </svg>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStop={(_, node) => onMove(node.id, Math.round(node.position.x), Math.round(node.position.y))}
        onNodeClick={(_, node) => {
          if (connectionEnded.current) return;
          if (!run) onSelect({ kind: "state", id: node.id });
          else if (waiting && node.id !== runState) onGoto(node.id);
        }}
        onNodeDoubleClick={(_, node) => { if (!run) onOpen(node.id); }}
        onEdgeClick={(_, edge) => clickTransition(edge.id)}
        onPaneClick={() => { if (!run) onSelect(null); }}
        onConnect={({ source, target }) => onConnect(source, target)}
        onConnectEnd={() => {
          connectionEnded.current = true;
          setTimeout(() => { connectionEnded.current = false; });
        }}
        nodesDraggable={!run}
        elementsSelectable={!run}
        nodesConnectable={!run}
        connectOnClick={false}
        // pointer must move a bit first, so click on dot does not make loop
        connectionDragThreshold={8}
        // delete key handled by page, graph changes only through choreography
        deleteKeyCode={null}
        zoomOnDoubleClick={false}
        minZoom={0.3}
        maxZoom={2}
        onInit={setFlow}
        fitView
        fitViewOptions={FIT_VIEW}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
