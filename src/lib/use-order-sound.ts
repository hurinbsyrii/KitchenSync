"use client";

import { useCallback, useEffect, useRef } from "react";

export function useOrderSound() {
  const contextRef = useRef<AudioContext | null>(null);

  // Always enable audio, retrying on user gestures when autoplay is blocked.
  const unlock = useCallback(() => {
    if (typeof window.AudioContext === "undefined") return;
    try {
      const context = contextRef.current ?? new AudioContext();
      contextRef.current = context;
      if (context.state !== "running") void context.resume().catch(() => {});
    } catch {
      // Retry on the next interaction if the audio device is unavailable.
    }
  }, []);

  useEffect(() => {
    unlock();
    window.addEventListener("click", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("click", unlock);
      window.removeEventListener("keydown", unlock);
      const context = contextRef.current;
      contextRef.current = null;
      if (context) {
        void context.close().catch(() => {});
      }
    };
  }, [unlock]);

  const playOrderSound = useCallback(() => {
    const context = contextRef.current;
    if (!context || context.state !== "running") return;
    try {
      // A short, soft two-note chime, generated locally without an audio download.
      const now = context.currentTime;
      for (const [offset, frequency] of [
        [0, 880],
        [0.24, 660],
      ]) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const start = now + offset;
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(frequency, start);
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(0.22, start + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.4);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.onended = () => {
          oscillator.disconnect();
          gain.disconnect();
        };
        oscillator.start(start);
        oscillator.stop(start + 0.42);
      }
    } catch {
      // An audio/device failure must never interrupt incoming order updates.
    }
  }, []);

  return { playOrderSound };
}
