/** Turnier im Admin laden, regelmäßig aktualisieren und Änderungen mit Versionsschutz speichern. */
import { useCallback, useRef, useState } from "react";
import type { Plan, TurnierConfig } from "../../engine";
import type { Runtime, TournamentDoc } from "../../shared/api";
import { api, errorText } from "../api";
import { usePolledDoc } from "../sync";

type DocResponse = { ok: true; tournament: TournamentDoc } | { ok: true; unchanged: true };

export interface SaveInput {
  config?: TurnierConfig;
  plan?: Plan;
  runtime?: Runtime;
  eventId?: string | null;
  auditAction?: string;
  auditDetails?: unknown;
}

export function useAdminDoc(id: string) {
  const fetcher = useCallback(async (rev: number | null) => {
    const res = await api<DocResponse>(`/api/admin/tournaments/${encodeURIComponent(id)}${rev != null ? `?rev=${rev}` : ""}`);
    return "tournament" in res ? res.tournament : null;
  }, [id]);
  const polled = usePolledDoc<TournamentDoc>(fetcher, null, 10000);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const docRef = useRef(polled.doc);
  docRef.current = polled.doc;

  /** Speichert und gibt das neue Dokument zurück (oder null bei Fehler; saveError ist dann gesetzt). */
  const save = useCallback(
    async (input: SaveInput): Promise<TournamentDoc | null> => {
      const doc = docRef.current;
      if (!doc) return null;
      setSaving(true);
      setSaveError(null);
      try {
        const res = await api<{ ok: true; tournament: TournamentDoc }>(`/api/admin/tournaments/${encodeURIComponent(id)}`, {
          method: "PUT",
          body: {
            version: doc.version,
            config: input.config ?? doc.config,
            plan: input.plan ?? doc.plan,
            runtime: input.runtime ?? doc.runtime,
            eventId: input.eventId === undefined ? doc.eventId : input.eventId,
            auditAction: input.auditAction,
            auditDetails: input.auditDetails,
          },
        });
        polled.setDoc(res.tournament);
        return res.tournament;
      } catch (err) {
        setSaveError(errorText(err));
        void polled.reload();
        return null;
      } finally {
        setSaving(false);
      }
    },
    [id, polled],
  );

  /** Konfiguration ändern; gibt es schon einen Plan, wird „Neu planen nötig“ markiert. */
  const saveConfig = useCallback(
    async (config: TurnierConfig, auditAction?: string, auditDetails?: unknown) => {
      const doc = docRef.current;
      if (!doc) return null;
      const hasPlan = Object.values(doc.plan.groups).some((g) => g.rounds.length > 0);
      return save({ config, runtime: hasPlan ? { ...doc.runtime, planStale: true } : doc.runtime, auditAction, auditDetails });
    },
    [save],
  );

  return { ...polled, save, saveConfig, saving, saveError, setSaveError };
}

export type AdminDocState = ReturnType<typeof useAdminDoc>;
