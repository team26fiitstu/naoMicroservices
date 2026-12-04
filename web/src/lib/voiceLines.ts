// older configs mark frame without text with it, robot ignores this exact value
export const NO_VOICE_TEXT = "Nothing so far";

// same rule as robot, which says only lines passing it
export const hasVoiceText = (text?: string) => !!text && text.trim() !== "" && text.trim() !== NO_VOICE_TEXT;

// Frame voice lines as stored by exerciseConfigService and read by robot
export type VoiceLinesConfig = {
  // older single text, robot says it only when no line has text
  extractedText?: string;
  // seconds before extractedText
  wait?: number | string;
  lang?: string;
  speed?: number;
  // lines said in key order, recorded ones also keep fileName of their audio
  voice_lines_configs?: Record<string, StoredVoiceLine>;
};
type StoredVoiceLine = { translation?: string; wait?: number | string; [field: string]: unknown };

// line of frame, wait in seconds before it, stored keeps fields editor does not use (recorded audio)
export type VoiceLine = { text: string; wait: number; stored: Record<string, unknown> };

const seconds = (value: unknown) => Math.max(0, Number(value) || 0);

// lines of stored config; recorded configs also keep all lines joined in extractedText, so list wins over it
export function voiceLinesFromConfig(config: VoiceLinesConfig): VoiceLine[] {
  const lines = Object.entries(config.voice_lines_configs ?? {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, { translation, wait, ...stored }]) => ({ text: translation ?? "", wait: seconds(wait), stored }))
    .filter((line) => hasVoiceText(line.text));
  if (lines.length || !hasVoiceText(config.extractedText)) return lines;
  return [{ text: config.extractedText!.trim(), wait: seconds(config.wait), stored: {} }];
}

// config robot says line by line, empty lines left out, keys keep order
export function voiceLinesConfig(lines: VoiceLine[], lang: string, speed: number): VoiceLinesConfig {
  const said = lines.filter((line) => hasVoiceText(line.text));
  return {
    lang,
    speed,
    voice_lines_configs: Object.fromEntries(said.map((line, i) => [
      String(i).padStart(3, "0"),
      { ...line.stored, translation: line.text.trim(), ...(line.wait > 0 && { wait: line.wait }) },
    ])),
  };
}

// NAOqi language names
export const SPEECH_LANGUAGES: [string, string][] = [
  ["English", "Angličtina"],
  ["Czech", "Čeština"],
  ["Chinese", "Čínština"],
  ["Russian", "Ruština"],
];
export const speechLanguageLabel = (language: string) =>
  SPEECH_LANGUAGES.find(([value]) => value === language)?.[1] ?? language;
export const SPEECH_SPEEDS = [25, 50, 75, 100];
// options for selects of language and speed
export const SPEECH_LANGUAGE_OPTIONS = SPEECH_LANGUAGES.map(([value, label]) => ({ value, label }));
export const SPEECH_SPEED_OPTIONS = SPEECH_SPEEDS.map((rate) => ({ value: String(rate), label: `${rate} %` }));
export const DEFAULT_SPEECH_LANGUAGE = "English";
export const DEFAULT_SPEECH_SPEED = 100;

export const blobToBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split("base64,")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
