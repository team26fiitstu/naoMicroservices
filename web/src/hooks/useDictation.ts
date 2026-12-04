import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { blobToBase64 } from "@/lib/voiceLines";

export type Dictation = "idle" | "recording" | "transcribing";

export const DICTATION_STATUS: Record<Dictation, string> = { idle: "", recording: "Nahrávam…", transcribing: "Prepisujem…" };

type Handlers = {
  onText: (text: string) => void;
  onError: (action: string, err: unknown) => void;
  onInfo?: (message: string) => void;
};

// record from microphone, second toggle stops and transcribes, recognized text goes to onText
export function useDictation({ onText, onError, onInfo }: Handlers) {
  const [dictation, setDictation] = useState<Dictation>("idle");
  const recorder = useRef<MediaRecorder | null>(null);
  // latest handlers, recording outlives render that started it
  const handlers = useRef({ onText, onError, onInfo });
  useEffect(() => {
    handlers.current = { onText, onError, onInfo };
  });

  // release microphone when component unmounts mid-recording
  useEffect(() => () => recorder.current?.stream.getTracks().forEach((track) => track.stop()), []);

  const toggle = async () => {
    if (dictation === "recording") {
      recorder.current?.stop();
      return;
    }
    if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported("audio/webm")) {
      onError("Diktovanie nie je v tomto prehliadači podporované", new Error("Použite Chrome alebo Edge."));
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      onError("Mikrofón nie je dostupný", err);
      return;
    }

    const chunks: Blob[] = [];
    const mediaRecorder = new MediaRecorder(stream, { mimeType: "audio/webm" });
    mediaRecorder.ondataavailable = (event) => chunks.push(event.data);
    mediaRecorder.onstop = async () => {
      stream.getTracks().forEach((track) => track.stop());
      setDictation("transcribing");
      try {
        const audio = await blobToBase64(new Blob(chunks, { type: "audio/webm" }));
        const { translation } = await api<{ translation?: string }>("/translate/webm", {
          method: "POST",
          json: { audio_file: audio, model: "large-v1" },
        });
        const recognized = translation?.trim();
        if (recognized) handlers.current.onText(recognized);
        else handlers.current.onInfo?.("Nič sa nerozpoznalo.");
      } catch (err) {
        handlers.current.onError("Prepis reči zlyhal", err);
      } finally {
        setDictation("idle");
      }
    };
    mediaRecorder.start();
    recorder.current = mediaRecorder;
    setDictation("recording");
  };

  return { dictation, toggle };
}
