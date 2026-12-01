import { useEffect, useState } from "react";
import { isLlmConfigured } from "@/lib/llm";

export function useAiMode() {
  const [aiAvailable, setAiAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    isLlmConfigured().then((configured) => {
      if (active) setAiAvailable((current) => current ?? configured);
    });
    return () => { active = false; };
  }, []);
  return { aiAvailable: aiAvailable ?? false, setAiAvailable };
}
