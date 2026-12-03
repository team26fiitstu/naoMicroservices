import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { ExerciseSelect } from "@/components/exercise/exerciseSelect";
import { NewExerciseForm } from "@/components/exercise/newExerciseForm";
import { NewActionStateForm } from "@/components/choreography/newActionStateForm";
import type { ExerciseRef, ExerciseSummary } from "@/lib/exercises";

type Props = {
  // all saved exercises, same one may be added several times
  exercises: ExerciseSummary[];
  onAddExisting: (exercise: ExerciseRef) => void;
  // resolves false when state not saved
  onAddNew: (exercise: ExerciseRef) => Promise<boolean>;
  onError: (action: string, err: unknown) => void;
  onReject: () => void;
  onClose: () => void;
  // files processed, page blocks closing and run
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
};

// new state from saved exercise, or from new videos and images, each file own state
export function AddStatePanel({ exercises, onAddExisting, onAddNew, onError, onReject, onClose, busy, onBusyChange }: Props) {
  const [exerciseId, setExerciseId] = useState("");

  const addExisting = () => {
    const exercise = exercises.find((e) => e.id === exerciseId);
    if (!exercise) return;
    onAddExisting(exercise);
    setExerciseId("");
  };

  return (
    <Panel title="Pridať stav" onClose={onClose} closeDisabled={busy}>

      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">Existujúce cvičenie</p>
        <div className="flex flex-wrap gap-2">
          <ExerciseSelect
            className="max-w-sm"
            exercises={exercises}
            value={exerciseId}
            onValueChange={setExerciseId}
            placeholder="Vyberte cvičenie…"
            emptyText="Zatiaľ žiadne cvičenia"
          />
          <Button size="sm" onClick={addExisting} disabled={!exerciseId}>
            <Plus className="h-3.5 w-3.5" />
            Pridať
          </Button>
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">Nové cvičenie</p>
        <NewExerciseForm
          submitLabel="Vytvoriť a pridať"
          onCreated={onAddNew}
          failedText="Stav sa nepodarilo uložiť."
          onError={onError}
          onReject={onReject}
          onBusyChange={onBusyChange}
        />
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">Stav bez videa</p>
        <NewActionStateForm
          onCreated={onAddNew}
          onError={onError}
          busy={busy}
          onBusyChange={onBusyChange}
        />
      </div>
    </Panel>
  );
}
