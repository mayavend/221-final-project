"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { clearCgm, readCgm, storeCgm } from "@/lib/dexcom-storage";
import type { CgmReading } from "@/lib/dexcom";

const UPDATE_KEY = "diabetes-tracker-cgm-updated";
const DexcomContext = createContext<{
  readings: CgmReading[];
  ready: boolean;
  error: string;
  importReadings: typeof storeCgm;
  clearReadings: typeof clearCgm;
} | null>(null);

export function DexcomProvider({ children }: { children: ReactNode }) {
  const [readings, setReadings] = useState<CgmReading[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      setReadings(await readCgm());
      setError("");
    } catch {
      setError("Sensor history is unavailable. Check that your browser allows site storage.");
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => void refresh());
    function onStorage(event: StorageEvent) {
      if (event.key === UPDATE_KEY || event.key === null) void refresh();
    }
    window.addEventListener("storage", onStorage);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("storage", onStorage);
    };
  }, [refresh]);

  async function refreshAfterWrite() {
    await refresh();
    try {
      localStorage.setItem(UPDATE_KEY, crypto.randomUUID());
    } catch {
      // IndexedDB may still be available when the cross-tab notification is blocked.
    }
  }

  return (
    <DexcomContext.Provider value={{
      readings, ready, error,
      async importReadings(batch) {
        const result = await storeCgm(batch);
        await refreshAfterWrite();
        return result;
      },
      async clearReadings() {
        await clearCgm();
        await refreshAfterWrite();
      },
    }}>
      {children}
    </DexcomContext.Provider>
  );
}

export function useDexcom() {
  const context = useContext(DexcomContext);
  if (!context) throw new Error("useDexcom requires DexcomProvider.");
  return context;
}
