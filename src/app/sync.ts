/**
 * Daten holen und Ergebnisse speichern, auch bei schlechtem Netz:
 * - usePolledDoc: lädt das Turnier, fragt dann regelmäßig nur nach Neuem (?rev=), hält den
 *   letzten Stand im Gerät, damit die Seite auch offline etwas zeigt.
 * - useResultQueue: Ergebnisse gehen in eine Warteschlange im Gerät (localStorage) und werden
 *   der Reihe nach gesendet. Ohne Netz bleiben sie dort, bis die Verbindung zurück ist.
 *   Hat inzwischen jemand anderes einen anderen Wert gespeichert, entsteht ein Konflikt, den
 *   die Person auflöst (nie stilles Überschreiben).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Ergebnis } from "../engine";
import type { ResultConflict, ResultInput } from "../shared/api";
import { api, ApiError, errorText } from "./api";

function readStore<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeStore(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Speicher voll oder gesperrt: dann eben nur im Arbeitsspeicher */
  }
}

export interface PolledState<T> {
  doc: T | null;
  error: string | null;
  /** letzter Abruf fehlgeschlagen, angezeigt wird der gespeicherte Stand */
  stale: boolean;
  loading: boolean;
  lastSync: Date | null;
  reload: () => Promise<void>;
  setDoc: (doc: T) => void;
}

/**
 * fetcher(rev) liefert das neue Dokument oder null, wenn sich nichts geändert hat.
 * cacheKey: Schlüssel für den letzten Stand im Gerät (null = nicht speichern).
 */
export function usePolledDoc<T extends { revision: number }>(fetcher: (rev: number | null) => Promise<T | null>, cacheKey: string | null, intervalMs = 5000): PolledState<T> {
  const [doc, setDocState] = useState<T | null>(() => (cacheKey ? readStore<T | null>(cacheKey, null) : null));
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [loading, setLoading] = useState(true);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const revRef = useRef<number | null>(null);
  const fetchRef = useRef(fetcher);
  fetchRef.current = fetcher;
  const busy = useRef(false);
  const fresh = useRef(false);

  const setDoc = useCallback(
    (d: T) => {
      revRef.current = d.revision;
      fresh.current = true;
      setDocState(d);
      if (cacheKey) writeStore(cacheKey, d);
    },
    [cacheKey],
  );

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      // Der gespeicherte Stand wird nur angezeigt; abgefragt wird beim ersten Mal vollständig.
      const d = await fetchRef.current(fresh.current ? revRef.current : null);
      if (d) setDoc(d);
      setError(null);
      setStale(false);
      setLastSync(new Date());
    } catch (err) {
      setError(errorText(err));
      setStale(true);
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [setDoc]);

  useEffect(() => {
    void load();
    if (intervalMs <= 0) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, intervalMs);
    const onVis = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", onVis);
    };
  }, [load, intervalMs]);

  return { doc, error, stale, loading, lastSync, reload: load, setDoc };
}

export interface PendingResult extends ResultInput {
  matchId: string;
  queuedAt: string;
}

export interface QueueConflict {
  matchId: string;
  mine: { team1: number | null; team2: number | null };
  players: string[];
  current: Ergebnis | null;
  message: string;
  kind: "version" | "players" | "error";
}

type SaveResponse = { ok: true; result: Ergebnis | null; revision: number } | ResultConflict;

export interface ResultQueue {
  pending: PendingResult[];
  conflicts: QueueConflict[];
  sending: boolean;
  offline: boolean;
  submit: (matchId: string, input: ResultInput) => void;
  /** mine: eigenen Wert trotzdem speichern; theirs: gespeicherten Wert behalten */
  resolve: (matchId: string, choice: "mine" | "theirs") => void;
  flush: () => Promise<void>;
}

export function useResultQueue(storageKey: string, endpointFor: (matchId: string) => string, onSaved: (matchId: string, result: Ergebnis | null) => void): ResultQueue {
  const [pending, setPending] = useState<PendingResult[]>(() => readStore(`${storageKey}:queue`, []));
  const [conflicts, setConflicts] = useState<QueueConflict[]>(() => readStore(`${storageKey}:conflicts`, []));
  const [sending, setSending] = useState(false);
  const [offline, setOffline] = useState(false);
  const pendingRef = useRef(pending);
  const conflictsRef = useRef(conflicts);
  const savedRef = useRef(onSaved);
  savedRef.current = onSaved;
  const running = useRef(false);

  const storePending = useCallback(
    (list: PendingResult[]) => {
      pendingRef.current = list;
      setPending(list);
      writeStore(`${storageKey}:queue`, list);
    },
    [storageKey],
  );
  const storeConflicts = useCallback(
    (list: QueueConflict[]) => {
      conflictsRef.current = list;
      setConflicts(list);
      writeStore(`${storageKey}:conflicts`, list);
    },
    [storageKey],
  );

  const flush = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setSending(true);
    try {
      while (pendingRef.current.length > 0) {
        const item = pendingRef.current[0]!;
        try {
          const res = await api<SaveResponse>(endpointFor(item.matchId), {
            body: { team1: item.team1, team2: item.team2, players: item.players, baseVersion: item.baseVersion, force: item.force },
          });
          // Nur entfernen, wenn in der Zwischenzeit kein neuerer Eintrag für dasselbe Match kam
          // Folgeeinträge für dasselbe Match bauen auf dem eben gespeicherten Stand auf (keine Konflikte mit sich selbst)
          const savedVersion = res.ok ? (res.result?.version ?? 0) : null;
          const rest = pendingRef.current
            .filter((p) => p !== item)
            .map((p) => (savedVersion !== null && p.matchId === item.matchId ? { ...p, baseVersion: savedVersion } : p));
          storePending(rest);
          if (res.ok) savedRef.current(item.matchId, res.result);
          else {
            storeConflicts([
              ...conflictsRef.current.filter((c) => c.matchId !== item.matchId),
              { matchId: item.matchId, mine: { team1: item.team1, team2: item.team2 }, players: item.players, current: res.current, message: res.message, kind: res.conflict },
            ]);
            if (res.current) savedRef.current(item.matchId, res.current);
          }
          setOffline(false);
        } catch (err) {
          if (err instanceof ApiError && err.offline) {
            setOffline(true);
            break;
          }
          // Dauerhafter Fehler (z. B. Match nicht mehr im Plan, PIN abgelaufen): als Konflikt zeigen
          storePending(pendingRef.current.filter((p) => p !== item));
          storeConflicts([
            ...conflictsRef.current.filter((c) => c.matchId !== item.matchId),
            { matchId: item.matchId, mine: { team1: item.team1, team2: item.team2 }, players: item.players, current: null, message: errorText(err), kind: "error" },
          ]);
          if (err instanceof ApiError && err.status === 401) break;
        }
      }
    } finally {
      running.current = false;
      setSending(false);
    }
  }, [endpointFor, storePending, storeConflicts]);

  const submit = useCallback(
    (matchId: string, input: ResultInput) => {
      const item: PendingResult = { ...input, matchId, queuedAt: new Date().toISOString() };
      // Ein neuerer Wert ersetzt einen noch nicht gesendeten für dasselbe Match
      const inFlight = running.current ? pendingRef.current[0] : undefined;
      storePending([...pendingRef.current.filter((p) => p.matchId !== matchId || p === inFlight), item]);
      storeConflicts(conflictsRef.current.filter((c) => c.matchId !== matchId));
      void flush();
    },
    [flush, storePending, storeConflicts],
  );

  const resolve = useCallback(
    (matchId: string, choice: "mine" | "theirs") => {
      const c = conflictsRef.current.find((x) => x.matchId === matchId);
      storeConflicts(conflictsRef.current.filter((x) => x.matchId !== matchId));
      if (c && choice === "mine" && c.kind === "version") {
        submit(matchId, { team1: c.mine.team1, team2: c.mine.team2, players: c.players, baseVersion: c.current?.version ?? 0, force: true });
      }
    },
    [storeConflicts, submit],
  );

  useEffect(() => {
    void flush();
    const retry = setInterval(() => {
      if (pendingRef.current.length > 0) void flush();
    }, 5000);
    const onOnline = () => void flush();
    window.addEventListener("online", onOnline);
    return () => {
      clearInterval(retry);
      window.removeEventListener("online", onOnline);
    };
  }, [flush]);

  return { pending, conflicts, sending, offline, submit, resolve, flush };
}
