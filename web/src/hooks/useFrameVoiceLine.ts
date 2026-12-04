import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { failureText, robotCommandFailureText } from "@/lib/errors";
import type { StatusType } from "@/hooks/useStatus";
import {
  NO_VOICE_TEXT,
  hasVoiceText,
  voiceTextFromConfig,
  DEFAULT_SPEECH_LANGUAGE,
  DEFAULT_SPEECH_SPEED,
  type VoiceLinesConfig,
} from "@/lib/voiceLines";

// What NAO says on frame, saved on blur, after dictation and on voice change
export function useFrameVoiceLine(
  exerciseId: string,
  frameIdx: number,
  showStatus: (type: StatusType, text: string) => void,
) {
  const [text, setText] = useState("");
  const [language, setLanguage] = useState<string>(DEFAULT_SPEECH_LANGUAGE);
  const [speed, setSpeed] = useState<number>(DEFAULT_SPEECH_SPEED);
  const [saved, setSaved] = useState(false);
  const [saying, setSaying] = useState(false);
  const savedText = useRef("");
  const configPath = `/voiceLines/config/exercise/${exerciseId}/frame/${frameIdx}`;

  useEffect(() => {
    api<VoiceLinesConfig>(configPath)
      .catch((): VoiceLinesConfig => ({}))
      .then((config) => {
        const loaded = voiceTextFromConfig(config);
        savedText.current = loaded;
        setText(loaded);
        if (config.lang) setLanguage(config.lang);
        if (config.speed !== undefined) setSpeed(Number(config.speed));
      });
  }, [configPath]);

  // field is the only source: saving drops older recorded lines, so a cleared field means silence
  const save = async (value: string, lang = language, rate = speed) => {
    const config: VoiceLinesConfig = { extractedText: hasVoiceText(value) ? value : NO_VOICE_TEXT, lang, speed: rate };
    try {
      await api(configPath, { method: "POST", json: { voice_lines: config } });
      savedText.current = value;
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      showStatus("error", failureText("Uloženie textu zlyhalo", err));
    }
  };

  const commitValue = (value: string, lang = language, rate = speed) => {
    if (value !== savedText.current || lang !== language || rate !== speed) save(value, lang, rate);
  };

  const changeVoice = (lang: string, rate: number) => {
    setLanguage(lang);
    setSpeed(rate);
    save(text, lang, rate);
  };

  // robot says text now, nothing saved
  const say = async () => {
    if (!hasVoiceText(text)) {
      showStatus("info", "Najprv napíšte, čo má robot povedať.");
      return;
    }
    setSaying(true);
    try {
      await api("/voiceLines/applyVoiceLine", {
        method: "POST",
        json: { voice_lines: { voice_lines_configs: { entire: { translation: text } }, lang: language, speed } },
      });
    } catch (err) {
      showStatus("error", robotCommandFailureText("Robot nemohol hovoriť", err));
    } finally {
      setSaying(false);
    }
  };

  return { text, setText, language, speed, saved, saying, commitValue, changeVoice, say, showStatus };
}
