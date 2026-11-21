"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type SoundState = "locked" | "on" | "off" | "unavailable";

export function useOrderSound() {
  const contextRef = useRef<AudioContext | null>(null);
  const muted = useRef(false);
  const [soundState, setSoundState] = useState<SoundState>("locked");

  // Create/resume audio inside a user gesture so browser autoplay rules allow it.
  const unlock = useCallback(() => {
    if (muted.current) return;
    if (typeof window.AudioContext === "undefined") {
      setSoundState("unavailable");
      return;
    }
    try {
      const context = contextRef.current ?? new AudioContext();
      contextRef.current = context;
      const syncState = () => {
        if (contextRef.current !== context) return;
        setSoundState(
          muted.current ? "off" : context.state === "running" ? "on" : "locked",
        );
      };
      context.onstatechange = syncState;
      void context.resume().then(syncState).catch(syncState);
    } catch {
      setSoundState("locked");
    }
  }, []);

  useEffect(() => {
    const onInteraction = (event: Event) => {
      // The sound button handles its own gesture, including its mute action.
      if (
        event.target instanceof Element &&
        event.target.closest("[data-order-sound]")
      )
        return;
      unlock();
    };
    window.addEventListener("click", onInteraction);
    window.addEventListener("keydown", onInteraction);
    return () => {
      window.removeEventListener("click", onInteraction);
      window.removeEventListener("keydown", onInteraction);
      const context = contextRef.current;
      contextRef.current = null;
      if (context) {
        context.onstatechange = null;
        void context.close().catch(() => {});
      }
    };
  }, [unlock]);

  const playOrderSound = useCallback(() => {
    const context = contextRef.current;
    if (muted.current || !context || context.state !== "running") return;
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

  const toggleOrderSound = useCallback(() => {
    if (soundState === "on") {
      muted.current = true;
      setSoundState("off");
    } else {
      muted.current = false;
      unlock();
    }
  }, [soundState, unlock]);

  return { soundState, playOrderSound, toggleOrderSound };
}
