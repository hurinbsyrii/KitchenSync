import { useRef, useState } from "react";
import { api } from "./client";

export function usePreparationMutation(reload: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const lock = useRef(false);
  const request = useRef({ key: "", id: "" });
  async function save(path: string, data: object, success: string) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setMessage("");
    const key = JSON.stringify({ path, data });
    if (request.current.key !== key)
      request.current = { key, id: crypto.randomUUID() };
    try {
      await api(path, { ...data, requestId: request.current.id });
      await reload();
      request.current = { key: "", id: "" };
      setMessage(success);
      return true;
    } catch (cause) {
      setMessage(
        cause instanceof Error
          ? cause.message
          : "Could not save. Please try again.",
      );
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, message, save, clearMessage: () => setMessage("") };
}
