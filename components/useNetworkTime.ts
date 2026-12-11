import { useEffect, useState } from "react";

export function useNetworkTime() {
  const [now, setNow] = useState(0);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let base = 0,
      mark = 0,
      active = true,
      seq = 0;
    function tick() {
      const elapsed = performance.now() - mark;
      if (base && elapsed < 180000)
        setNow(Math.floor((base + elapsed) / 1000) * 1000);
      else setNow(0);
    }
    async function sync() {
      const id = ++seq,
        start = performance.now();
      try {
        const r = await fetch("/api/hora", {
          cache: "no-store",
          signal: AbortSignal.timeout(6000),
        });
        const { utc } = await r.json();
        if (!r.ok || !Number.isSafeInteger(utc) || utc <= 0) throw Error();
        if (!active || id !== seq) return;
        mark = performance.now();
        base = utc + (mark - start) / 2;
        setOffline(false);
        tick();
      } catch {
        if (active && id === seq) setOffline(true);
      }
    }
    function resume() {
      if (!document.hidden) {
        base = 0;
        setNow(0);
        sync();
      }
    }
    sync();
    const refresh = setInterval(sync, 60000),
      clock = setInterval(tick, 250);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", sync);
    return () => {
      active = false;
      clearInterval(refresh);
      clearInterval(clock);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", sync);
    };
  }, []);
  return { now, offline };
}
