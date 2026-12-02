import { lazy, Suspense, useMemo, useState } from "react";
import { Dialog } from "radix-ui";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Loader2, MousePointerClick, Move, Play, Plus, Square, Workflow } from "lucide-react";
import { Page } from "@/components/layout/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirmDialog";
import { EmptyState } from "@/components/ui/emptyState";
import { LoadingState } from "@/components/ui/loadingState";
import { Input } from "@/components/ui/input";
import { NameInput } from "@/components/ui/nameInput";
import { StatusAlert } from "@/components/ui/statusAlert";
import { AddStatePanel } from "@/components/choreography/addStatePanel";
import { GraphInspector } from "@/components/choreography/graphInspector";
import { RunPanel } from "@/components/choreography/runPanel";
import { useChoreography } from "@/hooks/useChoreography";
import { useChoreographyRun } from "@/hooks/useChoreographyRun";
import { stateLabel, type ChoreographyState, type GraphSelection } from "@/lib/choreography";
import { failureText } from "@/lib/errors";

const ReactFlowCanvas = lazy(() => import("@/components/choreography/graphCanvas").then(({ GraphCanvas }) => ({ default: GraphCanvas })));
const MaxGraphCanvas = lazy(() => import("@/components/choreography/maxGraphCanvas"));

// keyed by id, so selection and panels start fresh for each choreography
export default function ChoreographyPage() {
  const { id = "" } = useParams();
  return <ChoreographyView key={id} id={id} />;
}

function ChoreographyView({ id }: { id: string }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const choreography = useChoreography(id);
  const { graph, exercises, loading, failed, recoveryFailed, unsaved, showStatus } = choreography;
  const control = useChoreographyRun(id, showStatus);
  const { run } = control;
  const starting = !run && control.sending;
  const editable = !run && !starting;
  const [selection, setSelection] = useState<GraphSelection>(null);
  const [adding, setAdding] = useState(false);
  const [addingBusy, setAddingBusy] = useState(false);
  const [connection, setConnection] = useState<{ from: string; to: string } | null>(null);
  const [transitionLabel, setTransitionLabel] = useState("");
  const [toRemove, setToRemove] = useState<ChoreographyState | null>(null);

  const exerciseById = useMemo(() => new Map(exercises.map((e) => [e.id, e])), [exercises]);
  // state opened as its exercise
  const openExercise = (stateId: string) => {
    const state = graph?.states.find((s) => s.id === stateId);
    if (state) navigate(`/exercises/${state.exercise_id}`);
  };

  const requestRemoveState = (stateId: string) => {
    if (!editable || stateId === graph?.initial_state) return;
    setToRemove(graph?.states.find((state) => state.id === stateId) ?? null);
  };

  const removeTransition = (transitionId: string) => {
    choreography.removeTransition(transitionId);
    setSelection(null);
  };

  const Canvas = params.get("editor") === "reactflow" ? ReactFlowCanvas : MaxGraphCanvas;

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
          <Button size="sm" variant={adding ? "secondary" : "outline"} onClick={() => setAdding((open) => !open)} disabled={!editable || addingBusy}>
            <Plus className="h-3.5 w-3.5" />
            Pridať stav
          </Button>
          <Button
            size="sm"
            onClick={() => {
              if (!choreography.canStart()) return;
              setAdding(false);
              setSelection(null);
              setConnection(null);
              setToRemove(null);
              control.start();
            }}
            disabled={!editable || addingBusy || loading || unsaved}
          >
            {control.sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Spustiť
          </Button>
        </>
      ))}
    >
      <StatusAlert status={choreography.status} />

      {recoveryFailed && <Button variant="outline" size="sm" onClick={choreography.reload}>Načítať uložený graf</Button>}

      {graph && (!editable ? <p className="text-sm font-medium">{graph.name}</p> : (
        <NameInput name={graph.name} label="Názov choreografie" onRename={choreography.rename} className="w-64" />
      ))}

      {adding && graph && editable && (
        <AddStatePanel
          exercises={exercises}
          onAddExisting={choreography.addState}
          onAddNew={choreography.addNewExercise}
          onError={(action, err) => showStatus("error", failureText(action, err))}
          onReject={() => showStatus("error", "Vyberte video alebo obrázok.")}
          onClose={() => setAdding(false)}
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
              {run ? "Zelený prechod pošle signál, klik na stav ho nastaví bez vykonania" : "Stavy presúvajte ťahaním. Prechod vytvorte potiahnutím z pravého bodu na cieľový stav."}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-(--layout-gap) fill-screen:flex-1 lg:grid-cols-[1fr_280px]">
            <Card className="overflow-hidden p-0">
              <Suspense fallback={<LoadingState text="Načítavam graf…" />}>
                <Canvas
                  graph={graph}
                  exercises={exerciseById}
                  selection={selection}
                  editable={editable}
                  onRouteError={() => showStatus("error", "Prechod nesmie prechádzať cez stav.")}
                  onSelect={setSelection}
                  onConnect={(from, to) => {
                    setTransitionLabel("");
                    setConnection({ from, to });
                  }}
                  onMove={choreography.moveState}
                  onBendsChange={choreography.setTransitionBends}
                  onRemoveTransition={connection || toRemove ? undefined : removeTransition}
                  onRequestRemoveState={connection || toRemove ? undefined : requestRemoveState}
                  onOpen={openExercise}
                  run={run}
                  onSignal={control.signal}
                  onGoto={control.goto}
                />
              </Suspense>
            </Card>
            {run ? (
              <RunPanel graph={graph} run={run} sending={control.sending} onSignal={control.signal} />
            ) : editable && (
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
                onDuplicate={choreography.duplicateState}
                onRemove={requestRemoveState}
              />
            )}
          </div>
        </div>
      )}

      {graph && connection && editable && (
        <Dialog.Root open onOpenChange={(open) => { if (!open) setConnection(null); }}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
            <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 space-y-2 rounded-base border bg-card p-6 text-card-foreground shadow-lg">
              <Dialog.Title className="text-base font-semibold">Pridať prechod</Dialog.Title>
              <Dialog.Description className="text-sm text-muted-foreground">
                {stateLabel(graph, connection.from)} → {stateLabel(graph, connection.to)}
              </Dialog.Description>
              <form
                className="space-y-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!transitionLabel.trim()) return;
                  choreography.addTransition(connection.from, connection.to, transitionLabel);
                  setConnection(null);
                }}
              >
                <div className="space-y-1">
                  <label htmlFor="new-transition-label" className="text-sm">Názov prechodu</label>
                  <Input id="new-transition-label" value={transitionLabel} onChange={(event) => setTransitionLabel(event.target.value)} required />
                </div>
                <div className="flex justify-end gap-2">
                  <Dialog.Close asChild><Button type="button" variant="outline" size="sm">Zrušiť</Button></Dialog.Close>
                  <Button type="submit" size="sm" disabled={!transitionLabel.trim()}>Pridať</Button>
                </div>
              </form>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}

      <ConfirmDialog
        open={toRemove !== null && editable}
        onOpenChange={(open) => { if (!open) setToRemove(null); }}
        title="Odstrániť stav z choreografie?"
        description={`Stav „${toRemove?.label}“ a jeho prechody sa odstránia z choreografie. Cvičenie zostane.`}
        confirmLabel="Odstrániť"
        onConfirm={() => {
          if (!toRemove || !editable) return;
          choreography.removeState(toRemove.id);
          setSelection(null);
        }}
      />
    </Page>
  );
}
