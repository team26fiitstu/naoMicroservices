import { useState, useEffect, useCallback } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Panel } from "@/components/ui/panel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MetaItem, MetaRow } from "@/components/ui/meta";
import { ExerciseNameInput } from "@/components/exercise/exerciseNameInput";
import { ConfirmDialog } from "@/components/ui/confirmDialog";
import { DeleteButton } from "@/components/ui/deleteButton";
import { EmptyState } from "@/components/ui/emptyState";
import { LoadingState } from "@/components/ui/loadingState";
import { exerciseDisplayName } from "@/lib/exerciseName";
import { StatusAlert } from "@/components/ui/statusAlert";
import { Page } from "@/components/layout/page";
import { useStatus } from "@/hooks/useStatus";
import { pluralSk } from "@/lib/plural";
import { failureText } from "@/lib/errors";
import { formatDateTime } from "@/lib/date";
import { NewExerciseForm } from "@/components/exercise/newExerciseForm";
import { useExerciseRun } from "@/hooks/useExerciseRun";
import { deleteExercise, deleteFailureText, listExercises, updateExercise, type ExerciseRef, type ExerciseSummary } from "@/lib/exercises";
import { Loader2, Play, Square, Film, CalendarDays, Flame, ArrowUpRight, Dumbbell, Plus } from "lucide-react";

export default function ExercisesPage() {
  const [exercises, setExercises] = useState<ExerciseSummary[]>([]);
  const [loading, setLoading]     = useState(true);
  const { status, show: showStatus, clear: clearStatus } = useStatus();
  const [deleting, setDeleting]   = useState<string | null>(null);
  const [toDelete, setToDelete]   = useState<ExerciseSummary | null>(null);
  // home page link may open the form right away
  const location = useLocation();
  const [creating, setCreating]   = useState((location.state as { create?: boolean } | null)?.create === true);
  const [createBusy, setCreateBusy] = useState(false);
  const navigate = useNavigate();
  const { running, runId, stopping, run, stop } = useExerciseRun(showStatus);
  // flag cleared from history, so reload and return do not open the form again
  useEffect(() => {
    if (location.state) navigate(".", { replace: true, state: null });
  }, [location.state, navigate]);

  // spinner only on first load, later reloads keep list visible
  const load = useCallback(async () => {
    try {
      setExercises(await listExercises());
    } catch (err) {
      showStatus("error", failureText("Načítanie cvičení zlyhalo", err));
    } finally {
      setLoading(false);
    }
  }, [showStatus]);

  useEffect(() => { load(); }, [load]);

  const handleDelete = async (id: string) => {
    setDeleting(id);
    try {
      await deleteExercise(id);
      setExercises((prev) => prev.filter((e) => e.id !== id));
      showStatus("success", "Cvičenie odstránené.");
    } catch (err) {
      showStatus("error", deleteFailureText(err));
    } finally {
      setDeleting(null);
    }
  };

  const renameExercise = async (id: string, name: string) => {
    try {
      await updateExercise(id, { name });
      setExercises((prev) => prev.map((e) => e.id === id ? { ...e, name } : e));
      return true;
    } catch (err) {
      showStatus("error", failureText("Premenovanie zlyhalo", err));
      return false;
    }
  };

  // single file opens its editor, batch stays on list and refreshes it
  const created = async (exercise: ExerciseRef, many: boolean) => {
    if (!many) navigate(`/exercises/${exercise.id}`, { state: { created: true } });
    else await load();
    return true;
  };

  const newButton = (
    <Button size="sm" onClick={() => setCreating(true)} disabled={creating}>
      <Plus className="h-3.5 w-3.5" />
      Nové cvičenie
    </Button>
  );

  return (
    <Page title="Cvičenia" description="Cvičenia z videí, obrázkov a póz robota." actions={newButton}>
      <StatusAlert status={status} />

      {creating && (
        <Panel title="Nové cvičenie" onClose={() => setCreating(false)} closeDisabled={createBusy}>
          <NewExerciseForm
            submitLabel="Vytvoriť cvičenie"
            onCreated={created}
            onError={(action, err) => showStatus("error", failureText(action, err))}
            onReject={() => showStatus("error", "Vyberte video alebo obrázok.")}
            onSelect={clearStatus}
            onBusyChange={setCreateBusy}
          />
        </Panel>
      )}

      {loading && <LoadingState text="Načítavam cvičenia…" />}

      {!loading && !creating && exercises.length === 0 && (
        <EmptyState icon={Dumbbell} text="Zatiaľ žiadne cvičenia." action={newButton} />
      )}

      {!loading && exercises.map((ex) => (
        <Card key={ex.id} className="flex-col gap-4 p-(--layout-gap) sm:flex-row sm:items-start">
          <div className="min-w-0 flex-1 space-y-1.5">
            <ExerciseNameInput name={ex.name} onRename={(name) => renameExercise(ex.id, name)} className="w-full max-w-sm" />

            <MetaRow>
              <MetaItem icon={Film}>{ex.frame_count} {pluralSk(ex.frame_count, "snímka", "snímky", "snímok")}</MetaItem>
              <MetaItem icon={CalendarDays}>{formatDateTime(ex.created_at)}</MetaItem>
              {ex.calories != null && (
                <MetaItem icon={Flame}>
                  {ex.calories} kcal
                  <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-normal">Odhad AI</Badge>
                </MetaItem>
              )}
            </MetaRow>

            {ex.description && (
              <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{ex.description}</p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button size="sm" variant="outline" asChild>
              <Link to={`/exercises/${ex.id}`}>
                <ArrowUpRight className="h-3.5 w-3.5" />
                Otvoriť
              </Link>
            </Button>
            {runId && running === ex.id ? (
              <Button size="sm" variant="outline" onClick={stop} disabled={stopping}>
                {stopping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Square className="h-3.5 w-3.5" />}
                {stopping ? "Zastavuje sa…" : "Zastaviť"}
              </Button>
            ) : (
              <Button size="sm" onClick={() => run(ex.id)} disabled={running !== null}>
                {running === ex.id
                  ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  : <Play className="h-3.5 w-3.5" />}
                {running === ex.id ? "Spúšťa sa…" : "Spustiť"}
              </Button>
            )}
            <DeleteButton label="Odstrániť cvičenie" deleting={deleting === ex.id} onClick={() => setToDelete(ex)} />
          </div>
        </Card>
      ))}

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => { if (!open) setToDelete(null); }}
        title="Odstrániť cvičenie?"
        description={`Cvičenie „${exerciseDisplayName(toDelete?.name)}“ sa natrvalo odstráni.`}
        confirmLabel="Odstrániť"
        onConfirm={() => { if (toDelete) handleDelete(toDelete.id); }}
      />
    </Page>
  );
}
