import { useCallback, useRef, useState } from "react";
type Alert = { id: string; message: string; time: number };
export function useAlerts(user: string) {
  const key = "stockview-alerts-" + user;
  const [alerts, set] = useState<Alert[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) || "[]");
    } catch {
      return [];
    }
  });
  const log = useRef(alerts);
  const [mute, setMute] = useState(false);
  const [popup, setPopup] = useState("");
  const audio = useRef<AudioContext | null>(null);
  function sound() {
    try {
      const ctx = (audio.current ??= new AudioContext());
      void ctx.resume();
      const tone = ctx.createOscillator(),
        gain = ctx.createGain();
      gain.gain.value = 0.05;
      tone.connect(gain).connect(ctx.destination);
      tone.start();
      tone.stop(ctx.currentTime + 0.2);
    } catch {}
  }
  const notify = useCallback(
    (id: string, message: string, time: number, audible=true) => {
      if (log.current.some((a) => a.id === id && a.time === time)) return;
      log.current = [{ id, message, time }, ...log.current].slice(0, 100);
      set(log.current);
      try {
        localStorage.setItem(key, JSON.stringify(log.current));
      } catch {}
      if (!mute) {
        setPopup(message);
        if(audible)sound();
      }
    },
    [key, mute],
  );
  return {
    alerts,
    notify,
    popup,
    setPopup,
    mute,
    setMute,
    sound,
    clear() {
      set([]);
      log.current = [];
      localStorage.removeItem(key);
    },
  };
}
