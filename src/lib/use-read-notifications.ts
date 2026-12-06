"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

const changeEvent = "ks-notifications-read";
const memory = new Map<string, string>();

function read(key: string) {
  if (memory.has(key)) return memory.get(key) ?? "";
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function write(key: string, value: string) {
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
    memory.delete(key);
  } catch {
    memory.set(key, value);
  }
  window.dispatchEvent(new Event(changeEvent));
}

export function useReadNotifications(
  workspaceId: string,
  activeKeys: string[],
) {
  const key = `ks-notifications-read:${workspaceId}`;
  const subscribe = useCallback(
    (listener: () => void) => {
      function onStorage(event: StorageEvent) {
        if (event.key === key || event.key === null) listener();
      }
      window.addEventListener("storage", onStorage);
      window.addEventListener(changeEvent, listener);
      return () => {
        window.removeEventListener("storage", onStorage);
        window.removeEventListener(changeEvent, listener);
      };
    },
    [key],
  );
  const snapshot = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => "",
  );
  const active = activeKeys.join("\n");

  useEffect(() => {
    // A resolved warning can become unread again if that condition recurs.
    const current = read(key);
    const currentKeys = new Set(active.split("\n"));
    const remaining = current
      .split("\n")
      .filter((item) => currentKeys.has(item))
      .join("\n");
    if (remaining !== current) write(key, remaining);
  }, [active, key]);

  function markRead(item: string) {
    const current = read(key);
    const entries = current ? current.split("\n") : [];
    if (!entries.includes(item)) write(key, [...entries, item].join("\n"));
  }

  return { readKeys: new Set(snapshot ? snapshot.split("\n") : []), markRead };
}
