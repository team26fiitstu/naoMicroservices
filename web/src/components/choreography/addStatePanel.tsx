import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { ExerciseSelect } from "@/components/exercise/exerciseSelect";
import { NewExerciseForm } from "@/components/exercise/newExerciseForm";
import { ActionStateForm } from "@/components/choreography/actionStateForm";
import type { AddStateMode } from "@/components/choreography/addStateMenu";
import type { ExerciseRef, ExerciseSummary } from "@/lib/exercises";
import type { ActionStateContent } from "@/lib/choreography";

type Props = {
  mode: AddStateMode;
  // all saved exercises, same one may be added several times
  exercises: ExerciseSummary[];
  onAddExisting: (exercise: ExerciseRef) => Promise<boolean>;
  // resolves false when state not saved
  onAddNew: (exercise: ExerciseRef) => Promise<boolean>;
  onAddAction: (content: ActionStateContent) => Promise<boolean>;
  onError: (action: string, err: unknown) => void;
  onInfo: (message: string) => void;
  onReject: () => void;
  onAdded: () => void;
  onClose: () => void;
  // files processed, page blocks closing and run
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
};

// Existing/new exercise choices share the original panel; direct action modes have focused forms.
export function AddStatePanel({ mode, exercises, onAddExisting, onAddNew, onAddAction, onError, onInfo, onReject, onAdded, onClose, busy, onBusyChange }: Props) {
  const [exerciseId, setExerciseId] = useState("");

  const addExisting = async () => {
    const exercise = exercises.find((e) => e.id === exerciseId);
    if (!exercise) return;
    if (await onAddExisting(exercise)) onAdded();
  };

  const title = {
    exercise: "Pridať stav",
    voice: "Pridať hlasovú repliku",
    pose: "Pridať pózu robota",
  }[mode];

  return (
    <Panel title={title} onClose={onClose} closeDisabled={busy}>
      {mode === "exercise" && (
        <>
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
              <Button size="sm" onClick={addExisting} disabled={!exerciseId || busy}>
                <Plus className="h-3.5 w-3.5" />
                Pridať
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Nové cvičenie</p>
            <NewExerciseForm
              submitLabel="Vytvoriť a pridať"
              onCreated={async (exercise, many) => {
                const added = await onAddNew(exercise);
                if (added && !many) onAdded();
                return added;
              }}
              failedText="Stav sa nepodarilo uložiť."
              onError={onError}
              onReject={onReject}
              onBusyChange={onBusyChange}
            />
          </div>
        </>
      )}

      {(mode === "voice" || mode === "pose") && (
        <ActionStateForm
          mode={mode}
          onCreated={async (content) => {
            const added = await onAddAction(content);
            if (added) onAdded();
            return added;
          }}
          onError={onError}
          onInfo={onInfo}
          busy={busy}
          onBusyChange={onBusyChange}
        />
      )}
    </Panel>
  );
}
