import { interpretEditCommand } from "@/lib/llm";
import { findPoses, type PoseCommand } from "@/lib/poses";
import { wordPattern } from "@/lib/text";

// Pose to insert before or after frame, pose null when not recognised
export type EditCommand = { pose: string | null; frame: number; side: "before" | "after" };

const NUM_WORDS: Record<string, number> = {
  "jeden": 1, "jedna": 1, "jedno": 1, "one": 1,
  "dva": 2, "dve": 2, "two": 2,
  "tri": 3, "three": 3,
  "štyri": 4, "four": 4,
  "päť": 5, "five": 5,
  "šesť": 6, "six": 6,
  "sedem": 7, "seven": 7,
  "osem": 8, "eight": 8,
  "deväť": 9, "nine": 9,
  "desať": 10, "ten": 10,
};

// Keyword fallback, whole words only, so "štyri" is not read as "tri" and "sedem" not as "sed"
function parseLocally(transcript: string, poses: PoseCommand[], frameCount: number): EditCommand | null {
  const side = wordPattern("pred|before").test(transcript) ? "before" : "after";

  const digits = transcript.match(/\d+/);
  const word = Object.keys(NUM_WORDS).find((w) => wordPattern(w).test(transcript));
  const frame = digits ? parseInt(digits[0]) : word ? NUM_WORDS[word] : null;
  if (!frame || frame < 1 || frame > frameCount) return null;

  const pose = findPoses(transcript).find((key) => poses.some((p) => p.name === key)) ?? null;
  return { pose, frame, side };
}

async function parseWithLlm(transcript: string, poses: PoseCommand[], frameCount: number): Promise<EditCommand | null> {
  const cmd = await interpretEditCommand(transcript, frameCount);
  if (!cmd.frame || !cmd.side) return null;
  const pose = cmd.pose && poses.some((p) => p.name === cmd.pose) ? cmd.pose : null;
  return { pose, frame: cmd.frame, side: cmd.side };
}

// Request success determines AI availability; recognition determines keyword fallback.
export async function parseEditCommand(transcript: string, poses: PoseCommand[], frameCount: number): Promise<{ command: EditCommand | null; aiAvailable: boolean }> {
  try {
    const command = await parseWithLlm(transcript, poses, frameCount);
    return { command: command ?? parseLocally(transcript, poses, frameCount), aiAvailable: true };
  } catch {
    return { command: parseLocally(transcript, poses, frameCount), aiAvailable: false };
  }
}
