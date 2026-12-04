import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { failureText } from "@/lib/errors";
import type { StatusType } from "@/hooks/useStatus";
import {
  DEFAULT_SPEECH_LANGUAGE,
  DEFAULT_SPEECH_SPEED,
  voiceLinesConfig,
  voiceLinesFromConfig,
  type VoiceLine,
  type VoiceLinesConfig,
} from "@/lib/voiceLines";

// key only for react lists, lines have no ids in config
export type EditableVoiceLine = VoiceLine & { key: number };

let lastKey = 0;
const editable = (line: VoiceLine): EditableVoiceLine => ({ ...line, key: ++lastKey });
const emptyLine = () => editable({ text: "", wait: 0, stored: {} });
// frame always shows at least one field to type into
const withField = (list: EditableVoiceLine[]) => (list.length ? list : [emptyLine()]);

// Lines NAO says on frame one after another, saved silently on commit of line and on every list or voice change
export function useFrameVoiceLines(
  exerciseId: string,
  frameIdx: number,
  showStatus: (type: StatusType, text: string) => void,
) {
  const [lines, setLines] = useState<EditableVoiceLine[]>(() => withField([]));
  // field locked until stored lines come, typed text would be replaced by them and save after failed load would wipe them
  const [loaded, setLoaded] = useState(false);
  const [language, setLanguage] = useState<string>(DEFAULT_SPEECH_LANGUAGE);
  const [speed, setSpeed] = useState<number>(DEFAULT_SPEECH_SPEED);
  // config last saved, unchanged list is not sent again
  const savedConfig = useRef("");
  const configPath = `/voiceLines/config/exercise/${exerciseId}/frame/${frameIdx}`;

  useEffect(() => {
    let active = true;
    api<VoiceLinesConfig>(configPath)
      .then((config) => {
        if (!active) return;
        const lang = config.lang ?? DEFAULT_SPEECH_LANGUAGE;
        const rate = config.speed !== undefined ? Number(config.speed) : DEFAULT_SPEECH_SPEED;
        const stored = voiceLinesFromConfig(config);
        savedConfig.current = JSON.stringify(voiceLinesConfig(stored, lang, rate));
        setLines(withField(stored.map(editable)));
        setLanguage(lang);
        setSpeed(rate);
        setLoaded(true);
      })
      .catch((err) => {
        if (active) showStatus("error", failureText("Načítanie replík zlyhalo", err));
      });
    return () => {
      active = false;
    };
  }, [configPath, showStatus]);

  // each save replaces whole config, so saves go one after another and last edit is stored last
  const queue = useRef(Promise.resolve());
  const save = (list: VoiceLine[], lang = language, rate = speed) => {
    const config = voiceLinesConfig(list, lang, rate);
    const body = JSON.stringify(config);
    queue.current = queue.current.then(async () => {
      if (body === savedConfig.current) return;
      try {
        await api(configPath, { method: "POST", json: { voice_lines: config } });
        savedConfig.current = body;
      } catch (err) {
        showStatus("error", failureText("Uloženie repliky zlyhalo", err));
      }
    });
  };

  const change = (key: number, patch: Partial<VoiceLine>) =>
    lines.map((line) => (line.key === key ? { ...line, ...patch } : line));

  // typing only, saved by saveLine
  const editLine = (key: number, patch: Partial<VoiceLine>) => setLines(change(key, patch));

  const saveLine = (key: number, patch: Partial<VoiceLine>) => {
    const next = change(key, patch);
    setLines(next);
    save(next);
  };

  const addLine = () => setLines([...lines, emptyLine()]);

  const removeLine = (key: number) => {
    const next = withField(lines.filter((line) => line.key !== key));
    setLines(next);
    save(next);
  };

  const changeVoice = (lang: string, rate: number) => {
    setLanguage(lang);
    setSpeed(rate);
    save(lines, lang, rate);
  };

  return { lines, loaded, language, speed, editLine, saveLine, addLine, removeLine, changeVoice };
}
