import { api, ApiError } from "@/lib/api";
import { failureText } from "@/lib/errors";
import { appendVideoRange, type VideoRange } from "@/lib/videoRange";
import { DEFAULT_SPEECH_SPEED, type VoiceLinesConfig } from "@/lib/voiceLines";

// What exercise was built from, "poses" means robot commands only
export type ExerciseSource = "video" | "image" | "poses";

export type ExerciseSummary = {
  id: string;
  invalid_schema: boolean;
  name: string;
  frame_count: number;
  created_at: string;
  repetitions: number;
  calories?: number | null;
  description?: string | null;
  source: ExerciseSource;
};

// enough of exercise to place it in choreography
export type ExerciseRef = Pick<ExerciseSummary, "id" | "name">;

export type RobotCommandCatalog = {
  commands: string[];
  descriptions?: Record<string, string>;
};

// Saved exercise fields changed from editor and exercise list
type ExerciseUpdate = { name?: string; calories?: number; description?: string };

// video processing chosen before upload, maxFrames null means whole range
export type VideoSettings = { fps: number; maxFrames: number | null };
export const DEFAULT_VIDEO_SETTINGS: VideoSettings = { fps: 1, maxFrames: 8 };

// Exercise name from uploaded file name without extension
export const nameFromFile = (file: File) => file.name.replace(/\.[^/.]+$/, "");

export const listExercises = () => api<ExerciseSummary[]>("/exercise/list");

export const listRobotCommands = () => api<RobotCommandCatalog>("/commands");

export const updateExercise = (id: string, fields: ExerciseUpdate) =>
  api(`/exercise/${id}/config`, { method: "PUT", json: fields });

export const deleteExercise = (id: string) => api(`/exercise/${id}`, { method: "DELETE" });

// 409: used in choreography, Slovak message from names instead of English server error
export function deleteFailureText(err: unknown) {
  if (!(err instanceof ApiError) || err.status !== 409) return failureText("Odstránenie zlyhalo", err);
  const body = err.body as { choreographies?: { name: string }[] } | undefined;
  const names = (body?.choreographies ?? []).map((c) => c.name).filter(Boolean);
  return names.length > 0
    ? `Cvičenie sa používa v choreografii: ${names.join(", ")}.`
    : "Cvičenie sa používa v choreografii a nedá sa odstrániť.";
}

// no body, repetitions from exercise config
export const runExercise = (id: string) => api(`/exercise/${id}/run`, { method: "POST" });

// Exercise from video part, fields like name, fps, max_frames passed to translator as is
function createExerciseFromVideo(file: File, range: VideoRange | null, fields: Record<string, string | number> = {}) {
  const form = new FormData();
  form.append("video", file);
  for (const [key, value] of Object.entries(fields)) form.append(key, String(value));
  appendVideoRange(form, range);
  return api<{ id: string }>("/exercise/from_video", { method: "POST", body: form });
}

function createExerciseFromImage(file: File, name: string) {
  const form = new FormData();
  form.append("image", file);
  form.append("name", name);
  return api<{ id: string }>("/exercise/from_image", { method: "POST", body: form });
}

// one way to create exercise from file: video with settings, image as single frame, name from file
export async function createExercise(file: File, range: VideoRange | null, { fps, maxFrames }: VideoSettings): Promise<ExerciseRef> {
  const name = nameFromFile(file);
  const { id } = file.type.startsWith("video/")
    ? await createExerciseFromVideo(file, range, { name, fps, max_frames: maxFrames ?? -1 })
    : await createExerciseFromImage(file, name);
  return { id, name };
}

type PoseResponse = { name: string; angles: number[] };

// Action-only states use the normal exercise playback path, but do not need media.
export async function createActionExercise(
  name: string,
  commandName: string,
  voiceText: string,
  language: string,
): Promise<ExerciseRef> {
  const pose = commandName
    ? await api<PoseResponse>(`/pose/${encodeURIComponent(commandName)}`)
    : null;
  const { id } = await api<{ id: string }>("/exercise/create", {
    method: "POST",
    json: {
      name,
      source: "poses",
      frames: [{
        keypoints: pose ? { pose_name: pose.name } : {},
        nao_angles: pose?.angles ?? [],
      }],
    },
  });

  if (voiceText) {
    const voiceLines: VoiceLinesConfig = {
      extractedText: voiceText,
      lang: language,
      speed: DEFAULT_SPEECH_SPEED,
    };
    try {
      await api(`/voiceLines/config/exercise/${id}/frame/0`, {
        method: "POST",
        json: { voice_lines: voiceLines },
      });
    } catch (err) {
      try {
        await deleteExercise(id);
      } catch (cleanupError) {
        const detail = (error: unknown) => error instanceof Error ? error.message : String(error);
        throw new Error(`Saving the voice line failed (${detail(err)}); removing the incomplete exercise also failed (${detail(cleanupError)}).`);
      }
      throw err;
    }
  }

  return { id, name };
}
