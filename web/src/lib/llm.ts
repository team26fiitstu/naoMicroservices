import { api } from "@/lib/api";
import type { Frame } from "@/lib/frames";

let configurationRequest: Promise<boolean> | undefined;

// Cache the initial configuration check for this browser page load.
export function isLlmConfigured(): Promise<boolean> {
  return configurationRequest ??= api<{ configured: boolean }>("/llm/status")
    .then(({ configured }) => configured)
    .catch(() => false);
}

// Task requests contain data only; the backend constructs and validates prompts.
function requestLlm<T>(path: string, input: unknown): Promise<T> {
  return api<T>(path, { method: "POST", json: input });
}

export function interpretVoiceCommands(transcript: string): Promise<{ commands: string[] }> {
  return requestLlm("/llm/voice-commands", { transcript });
}

export type LlmEditCommand = { pose: string | null; frame: number | null; side: "before" | "after" | null };

export function interpretEditCommand(transcript: string, frameCount: number): Promise<LlmEditCommand> {
  return requestLlm("/llm/edit-command", { transcript, frame_count: frameCount });
}

export function generateExerciseDescription(frames: Pick<Frame, "angles">[]): Promise<{ description: string }> {
  return requestLlm("/llm/exercise-description", { frames: frames.map(({ angles }) => ({ angles })) });
}

export function estimateExerciseCalories(frames: Pick<Frame, "angles">[]): Promise<{ calories: number }> {
  return requestLlm("/llm/calorie-estimate", { frames: frames.map(({ angles }) => ({ angles })) });
}
