import { useState } from "react";
import { ArrowLeftRight, ArrowRight, ArrowUpRight, Copy, Film, Flag, Gauge, Languages, PersonStanding, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MetaItem, MetaRow } from "@/components/ui/meta";
import { NameInput } from "@/components/ui/nameInput";
import { ExerciseSelect } from "@/components/exercise/exerciseSelect";
import { EXERCISE_SOURCES } from "@/components/exercise/exerciseSources";
import { ActionStateEditor } from "@/components/choreography/actionStateEditor";
import { stateLabel, type ActionStateContent, type Choreography, type GraphSelection } from "@/lib/choreography";
import { exerciseDisplayName } from "@/lib/exerciseName";
import type { ExerciseSummary } from "@/lib/exercises";
import { pluralSk } from "@/lib/plural";
import { poseLabel } from "@/lib/poses";
import { speechLanguageLabel } from "@/lib/voiceLines";

type Props = {
  graph: Choreography;
  selection: GraphSelection;
  exercises: Map<string, ExerciseSummary>;
  onRename: (stateId: string, label: string) => Promise<boolean>;
  onRenameTransition: (transitionId: string, label: string) => Promise<boolean>;
  onRemoveTransition: (transitionId: string) => void;
  onOpen: (stateId: string) => void;
  onSetInitial: (stateId: string) => void;
  // label, position and transitions stay
  onChangeExercise: (stateId: string, exerciseId: string) => void;
  onUpdateAction: (stateId: string, content: ActionStateContent) => Promise<boolean>;
  onError: (action: string, err: unknown) => void;
  onInfo: (message: string) => void;
  onDuplicate: (stateId: string) => void;
  onRemove: (stateId: string) => void;
};

// side panel with everything about selected state or transition, graph shows only labels
export function GraphInspector({ graph, selection, exercises, onRename, onRenameTransition, onRemoveTransition, onOpen, onSetInitial, onChangeExercise, onUpdateAction, onError, onInfo, onDuplicate, onRemove }: Props) {
  // id of state with open exercise picker, other selected state closes it
  const [changing, setChanging] = useState<string | null>(null);
  const state = selection?.kind === "state" ? graph.states.find((s) => s.id === selection.id) : undefined;
  const transition = selection?.kind === "transition" ? graph.transitions.find((t) => t.id === selection.id) : undefined;

  if (state) {
    const exercise = state.exercise_id ? exercises.get(state.exercise_id) : undefined;
    const source = exercise && EXERCISE_SOURCES[exercise.source];
    const initial = state.id === graph.initial_state;
    return (
      // name, facts and actions as three blocks
      <Card className="gap-5 p-(--layout-gap)">
        <NameInput name={state.label} label="Názov stavu" onRename={(label) => onRename(state.id, label)} />
        <div className="space-y-1.5">
          {state.pose && (
            <p className="flex items-center gap-1.5 text-sm text-foreground">
              <PersonStanding className="h-4 w-4 shrink-0 text-muted-foreground" />
              {poseLabel(state.pose)}
            </p>
          )}
          {state.voice_line && (
            <div className="space-y-1.5">
              <p className="whitespace-pre-wrap break-words text-sm text-foreground">{state.voice_line.text}</p>
              <MetaRow>
                <MetaItem icon={Languages}>{speechLanguageLabel(state.voice_line.lang)}</MetaItem>
                <MetaItem icon={Gauge}>{state.voice_line.speed} %</MetaItem>
              </MetaRow>
            </div>
          )}
          {exercise && (
            // exercise behind state, same exercise may be in several states
            <button
              type="button"
              onClick={() => onOpen(state.id)}
              title="Otvoriť cvičenie"
              className="flex max-w-full items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground hover:underline"
            >
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{exerciseDisplayName(exercise.name)}</span>
            </button>
          )}
          <MetaRow>
            {source && <MetaItem icon={source.icon}>{source.label}</MetaItem>}
            {exercise?.source === "video" && <MetaItem icon={Film}>{exercise.frame_count} {pluralSk(exercise.frame_count, "snímka", "snímky", "snímok")}</MetaItem>}
            {initial && <MetaItem icon={Flag}>Počiatočný</MetaItem>}
          </MetaRow>
        </div>
        <div className="flex flex-col gap-2">
          {state.exercise_id ? (
            <>
              <Button
                size="sm"
                variant={changing === state.id ? "secondary" : "outline"}
                className="w-full"
                onClick={() => setChanging(changing === state.id ? null : state.id)}
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                Zmeniť cvičenie
              </Button>
              {changing === state.id && (
                <ExerciseSelect
                  exercises={[...exercises.values()]}
                  value={state.exercise_id}
                  onValueChange={(exerciseId) => {
                    setChanging(null);
                    if (exerciseId !== state.exercise_id) onChangeExercise(state.id, exerciseId);
                  }}
                  placeholder="Vyberte cvičenie…"
                  emptyText="Zatiaľ žiadne cvičenia"
                />
              )}
            </>
          ) : (
            <ActionStateEditor
              key={state.id}
              state={state}
              mode={state.pose ? "pose" : "voice"}
              onSave={(content) => onUpdateAction(state.id, content)}
              onError={onError}
              onInfo={onInfo}
            />
          )}
          <Button size="sm" variant="outline" onClick={() => onSetInitial(state.id)} disabled={initial}>
            <Flag className="h-3.5 w-3.5" />
            Nastaviť ako počiatočný
          </Button>
          <Button size="sm" variant="outline" onClick={() => onDuplicate(state.id)}>
            <Copy className="h-3.5 w-3.5" />
            Duplikovať
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onRemove(state.id)}
            disabled={initial}
            title={initial ? "Počiatočný stav nemožno odstrániť" : undefined}
            className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Odstrániť z choreografie
          </Button>
        </div>
      </Card>
    );
  }

  if (transition) {
    return (
      // same three blocks as state: name, facts, actions
      <Card className="gap-5 p-(--layout-gap)">
        {/* keyed so new transition gets fresh field that focuses itself */}
        <NameInput
          key={transition.id}
          name={transition.label}
          label="Názov prechodu"
          onRename={(label) => onRenameTransition(transition.id, label)}
          autoFocus={selection?.created}
        />
        <div className="space-y-1.5">
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            {stateLabel(graph, transition.from)}
            <ArrowRight className="h-3.5 w-3.5" />
            {stateLabel(graph, transition.to)}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onRemoveTransition(transition.id)}
            className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Odstrániť prechod
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-(--layout-gap) text-xs leading-relaxed text-muted-foreground">
      Kliknite na stav alebo prechod pre detail. Dvojklik na cvičebný stav otvorí jeho cvičenie.
    </Card>
  );
}
