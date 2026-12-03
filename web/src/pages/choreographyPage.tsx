import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Loader2, MousePointerClick, Move, Play, Square, Workflow } from "lucide-react";
import { Page } from "@/components/layout/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirmDialog";
import { EmptyState } from "@/components/ui/emptyState";
import { LoadingState } from "@/components/ui/loadingState";
import { NameInput } from "@/components/ui/nameInput";
import { StatusAlert } from "@/components/ui/statusAlert";
import { AddStatePanel } from "@/components/choreography/addStatePanel";
import { AddStateMenu, type AddStateMode } from "@/components/choreography/addStateMenu";
import { GraphCanvas } from "@/components/choreography/graphCanvas";
import { GraphInspector } from "@/components/choreography/graphInspector";
import { RunPanel } from "@/components/choreography/runPanel";
import { useChoreography } from "@/hooks/useChoreography";
import { useChoreographyRun } from "@/hooks/useChoreographyRun";
import type { ChoreographyState, GraphSelection } from "@/lib/choreography";
import { failureText } from "@/lib/errors";
import { rememberOpened } from "@/lib/recent";

// keyed by id, so selection and panels start fresh for each choreography
export default function ChoreographyPage() {
  const { id = "" } = useParams();
  // home page continues from it
  useEffect(() => { if (id) rememberOpened("choreography", id); }, [id]);
  return <ChoreographyView key={id} id={id} />;
}

function ChoreographyView({ id }: { id: string }) {
  const navigate = useNavigate();
  const choreography = useChoreography(id);
  const { graph, exercises, loading, failed, showStatus } = choreography;
  const control = useChoreographyRun(id, showStatus);
  const { run } = control;
  const [selection, setSelection] = useState<GraphSelection>(null);
  const [addMode, setAddMode] = useState<AddStateMode | null>(null);
  const [addingBusy, setAddingBusy] = useState(false);
  const [toRemove, setToRemove] = useState<ChoreographyState | null>(null);

  const reportError = useCallback(
    (action: string, err: unknown) => showStatus("error", failureText(action, err)),
    [showStatus],
  );
  const reportInfo = useCallback((message: string) => showStatus("info", message), [showStatus]);
  const exerciseById = useMemo(() => new Map(exercises.map((e) => [e.id, e])), [exercises]);
  // state opened as its exercise
  const openExercise = (stateId: string) => {
    const state = graph?.states.find((s) => s.id === stateId);
    if (state?.exercise_id) navigate(`/exercises/${state.exercise_id}`);
  };

  const addTransition = (from: string, to: string) => {
    const transitionId = choreography.addTransition(from, to);
    if (transitionId) setSelection({ kind: "transition", id: transitionId, created: true });
  };

  const removeTransition = (transitionId: string) => {
    choreography.removeTransition(transitionId);
    setSelection(null);
  };

  // state removed after confirmation, initial one stays
  const requestRemoveState = (stateId: string) => {
    if (stateId !== graph?.initial_state) setToRemove(graph?.states.find((s) => s.id === stateId) ?? null);
  };

  // selection on whole page: click outside graph and side panel or escape clears it, delete key removes selected item
  const workspace = useRef<HTMLDivElement>(null);
  const removeSelected = useEffectEvent(() => {
    if (selection?.kind === "transition") removeTransition(selection.id);
    else if (selection) requestRemoveState(selection.id);
  });
  useEffect(() => {
    if (!selection || run) return;
    // open dropdown or dialog owns clicks and keys, click outside it only closes it
    const overlayOpen = () => !!document.querySelector("[data-radix-popper-content-wrapper], [role=dialog], [role=alertdialog]");
    const onPointerDown = (e: PointerEvent) => {
      if (!workspace.current?.contains(e.target as Node) && !overlayOpen()) setSelection(null);
    };
    // escape clears selection, delete or backspace removes selected item, fields keep their own keys, shortcuts with modifiers left to browser
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || overlayOpen() || (e.target as Element).closest("input, textarea, select, [contenteditable=true]")) return;
      if (e.key === "Escape") {
        setSelection(null);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeSelected();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [selection, run]);

  return (
    <Page
      title="Choreografia"
      description="Rozložte stavy, nastavte počiatočný a spustite na robotovi."
      back={{ to: "/choreographies", label: "Choreografie" }}
      fill
      actions={graph && (run ? (
        <Button size="sm" variant="outline" onClick={control.stop} disabled={control.sending}>
          <Square className="h-3.5 w-3.5" />
          Zastaviť
        </Button>
      ) : (
        <>
          <AddStateMenu
            disabled={addingBusy}
            onSelect={(mode) => { setAddMode(mode); setSelection(null); }}
          />
          <Button
            size="sm"
            onClick={() => { setAddMode(null); setSelection(null); control.start(); }}
            disabled={control.sending || addingBusy}
          >
            {control.sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Spustiť
          </Button>
        </>
      ))}
    >
      <StatusAlert status={choreography.status} />

      {graph && <NameInput name={graph.name} label="Názov choreografie" onRename={choreography.rename} className="w-64" />}

      {addMode && graph && !run && (
        <AddStatePanel
          mode={addMode}
          exercises={exercises}
          onAddExisting={choreography.addState}
          onAddNew={choreography.addNewExercise}
          onAddAction={choreography.addActionState}
          onError={reportError}
          onInfo={reportInfo}
          onReject={() => showStatus("error", "Vyberte video alebo obrázok.")}
          onAdded={() => setAddMode(null)}
          onClose={() => setAddMode(null)}
          busy={addingBusy}
          onBusyChange={setAddingBusy}
        />
      )}

      {loading && !graph && <LoadingState text="Načítavam choreografiu…" className="fill-screen:flex-1" />}

      {!loading && failed && (
        <EmptyState
          className="fill-screen:flex-1"
          icon={Workflow}
          text="Choreografiu sa nepodarilo načítať."
          action={<Button variant="outline" size="sm" onClick={choreography.reload}>Skúsiť znova</Button>}
        />
      )}

      {graph && (
        <div className="space-y-3 fill-screen:flex fill-screen:flex-1 fill-screen:flex-col">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-medium text-foreground">Stavy</h2>
            <Badge variant="secondary" className="tabular-nums">{graph.states.length}</Badge>
            <p className="ml-2 flex items-center gap-1 text-xs text-muted-foreground">
              {run ? <MousePointerClick className="h-3.5 w-3.5" /> : <Move className="h-3.5 w-3.5" />}
              {run ? "Zelený prechod pošle signál, klik na stav ho nastaví bez vykonania" : "Stavy presúvate ťahaním, prechod ťahaním z bodu na stave"}
            </p>
          </div>
          <div ref={workspace} className="grid grid-cols-1 gap-(--layout-gap) fill-screen:flex-1 lg:grid-cols-[1fr_280px]">
            <Card className="overflow-hidden p-0">
              <GraphCanvas
                graph={graph}
                exercises={exerciseById}
                selection={selection}
                onSelect={setSelection}
                onConnect={addTransition}
                onMove={choreography.moveState}
                onOpen={openExercise}
                run={run}
                onSignal={control.signal}
                onGoto={control.goto}
              />
            </Card>
            {run ? (
              <RunPanel graph={graph} run={run} sending={control.sending} onSignal={control.signal} />
            ) : (
              <GraphInspector
                graph={graph}
                selection={selection}
                exercises={exerciseById}
                onRename={choreography.renameState}
                onRenameTransition={choreography.renameTransition}
                onRemoveTransition={removeTransition}
                onOpen={openExercise}
                onSetInitial={choreography.setInitialState}
                onChangeExercise={choreography.changeExercise}
                onUpdateAction={choreography.updateActionState}
                onError={reportError}
                onInfo={reportInfo}
                onDuplicate={choreography.duplicateState}
                onRemove={requestRemoveState}
              />
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={toRemove !== null}
        onOpenChange={(open) => { if (!open) setToRemove(null); }}
        title="Odstrániť stav z choreografie?"
        description={`Stav „${toRemove?.label}“ a jeho prechody sa odstránia z choreografie.${toRemove?.exercise_id ? " Cvičenie zostane." : ""}`}
        confirmLabel="Odstrániť"
        onConfirm={() => {
          if (!toRemove) return;
          choreography.removeState(toRemove.id);
          setSelection(null);
        }}
      />
    </Page>
  );
}
