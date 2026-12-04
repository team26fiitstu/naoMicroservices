import { useEffect, useState } from "react";
import { Dumbbell, Loader2, Mic, Play, Square } from "lucide-react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { AddPoseMenu } from "@/components/exercise/addPoseMenu";
import { EmptyState } from "@/components/ui/emptyState";
import { LoadingState } from "@/components/ui/loadingState";
import { StatusAlert } from "@/components/ui/statusAlert";
import { Page } from "@/components/layout/page";
import { rememberOpened } from "@/lib/recent";
import { ExerciseInfo } from "@/components/exercise/exerciseInfo";
import { FrameList } from "@/components/exercise/frameList";
import { VoiceEditPanel } from "@/components/exercise/voiceEditPanel";
import { useExerciseEditor } from "@/hooks/useExerciseEditor";
import { useAiMode } from "@/hooks/useAiMode";

// keyed by id, so frames and panels start fresh for each exercise
export default function ExercisePage() {
  const { id = "" } = useParams();
  const created = (useLocation().state as { created?: boolean } | null)?.created === true;
  // home page continues from it
  useEffect(() => { if (id) rememberOpened("exercise", id); }, [id]);
  return <ExerciseView key={id} id={id} created={created} />;
}

// saved exercise: frame editing, voice poses and run on robot
function ExerciseView({ id, created }: { id: string; created: boolean }) {
  const editor = useExerciseEditor(id, created);
  const { aiAvailable, setAiAvailable } = useAiMode();
  // flag cleared from history, so reload and return do not show it again
  const navigate = useNavigate();
  useEffect(() => {
    if (created) navigate(".", { replace: true, state: null });
  }, [created, navigate]);
  const [voiceEditOpen, setVoiceEditOpen] = useState(false);
  const { frames, loadingFrames, failed } = editor;
  const hasFrames = frames.length > 0;
  // spinner only on first load, refresh after pose insert keeps frames on screen
  const opening = loadingFrames && !hasFrames;

  return (
    <Page
      title="Cvičenie"
      description="Upravte snímky, vložte pózy a spustite na robotovi."
      back={{ to: "/exercises", label: "Cvičenia" }}
      fill
      actions={
        <>
          <Button size="sm" variant={voiceEditOpen ? "secondary" : "outline"} onClick={() => setVoiceEditOpen((open) => !open)} disabled={!hasFrames}>
            <Mic className="h-3.5 w-3.5" />
            Hlasová úprava
          </Button>
          <AddPoseMenu
            poses={editor.poses}
            adding={editor.insertingAt !== null}
            disabled={failed || opening}
            onAdd={(pose) => editor.insertPose(frames.length, pose)}
          />
          {editor.runId ? (
            <Button size="sm" variant="outline" onClick={editor.stop} disabled={editor.stopping}>
              {editor.stopping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Square className="h-3.5 w-3.5" />}
              {editor.stopping ? "Zastavuje sa…" : "Zastaviť"}
            </Button>
          ) : (
            <Button size="sm" onClick={editor.run} disabled={editor.running || !hasFrames}>
              {editor.running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              {editor.running ? "Spúšťa sa…" : "Spustiť"}
            </Button>
          )}
        </>
      }
    >
      <StatusAlert status={editor.status} />

      {voiceEditOpen && (
        <VoiceEditPanel
          poses={editor.poses}
          frameCount={frames.length}
          aiAvailable={aiAvailable}
          onAiAvailable={setAiAvailable}
          onInsert={editor.insertPose}
          onClose={() => setVoiceEditOpen(false)}
        />
      )}

      {!failed && !opening && (
        <ExerciseInfo
          name={editor.exerciseName}
          onRename={editor.rename}
          calories={editor.calories}
          caloriesLoading={editor.caloriesLoading}
          description={editor.description}
          descLoading={editor.descLoading}
        />
      )}

      {opening && <LoadingState text="Načítavam snímky…" className="fill-screen:flex-1" />}

      {!opening && failed && (
        <EmptyState
          className="fill-screen:flex-1"
          icon={Dumbbell}
          text="Cvičenie sa nepodarilo načítať."
          action={<Button variant="outline" size="sm" onClick={() => editor.reload()}>Skúsiť znova</Button>}
        />
      )}

      {!failed && hasFrames && (
        <FrameList
          frames={frames}
          exerciseId={id}
          deletingAt={editor.deletingAt}
          onDelete={editor.deleteFrame}
          onReorder={editor.reorderFrames}
          showStatus={editor.showStatus}
        />
      )}

      {!loadingFrames && !failed && !hasFrames && (
        <EmptyState className="fill-screen:flex-1" text="Cvičenie nemá žiadne snímky." action={null} />
      )}
    </Page>
  );
}
