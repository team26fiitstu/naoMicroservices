import { useEffect, useRef } from "react";

// Calls poll right away and then every ms, the next call only after the previous one ends.
// poll handles its own errors; the latest poll is used, so it may be an inline function.
export function usePolling(poll: () => Promise<unknown>, ms: number) {
  const latest = useRef(poll);
  useEffect(() => {
    latest.current = poll;
  });

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      try {
        await latest.current();
      } finally {
        if (!stopped) timer = setTimeout(tick, ms);
      }
    };

    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [ms]);
}
