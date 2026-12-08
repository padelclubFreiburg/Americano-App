# CLAUDE.md – Turnier-App des Padel Club Freiburg e.V.

Diese Datei vor jeder Änderung lesen und im selben Commit mitpflegen, wenn sich Aufbau, Befehle, Regeln oder Entscheidungen ändern.

- Live: https://americano.padelclub-freiburg.de (Admin unter `/admin`, hinter Cloudflare Access)
- Repo: `padelclubFreiburg/Americano-App`, Standard-Branch `master`
- Sprache Deutsch, Ansprache **Du**, gendern mit Doppelpunkt (`Spieler:innen`). Namen: „Padel Club Freiburg e.V.“, kurz „PCF“, nie „PCFR“.
- Erscheinungsbild: CI-Guide v1.5 im Repo `vereinswebsite` (`docs/ci-guide.md`). Bei Design-Fragen gilt der Guide.
- Fabio (Vorstand) arbeitet nur im Browser und mergt alle PRs. **Claude hat keinen Cloudflare-Zugang**: deployt wird nur über GitHub Actions; Dashboard-Schritte als Anleitung in `docs/einrichtung.md`.

## Was die App macht

Americano-Turniere planen und am Turniertag durchführen: Teilnehmende aus den Event-Anmeldungen übernehmen und abgleichen, Gruppen nach Playtomic-Level einteilen, Spielplan erzeugen (faire Pausen, keine Wiederholung von Partner:innen, optional Teams nach Level ausgleichen), Ergebnisse eintragen (auch offline), Rangliste, Neuplanung bei Ausfällen, Zeitplan verschieben, Live-Ansicht für Spieler:innen.

## Stack

| Teil | Was |
| --- | --- |
| Hosting | **ein Cloudflare Worker** `pcf-americano` mit Static Assets (`dist/`) und API unter `/api/*`, eigene Domain `americano.padelclub-freiburg.de` |
| Daten | **D1** `pcf-americano`, Jurisdiction EU, Binding `DB`, Migrationen in `migrations/` |
| Frontend | React 19 als Single-Page-App (Vite 8), Tailwind CSS v4 mit den Tokens der Vereinsseite, Inter und Bebas Neue über Fontsource (nie Google Fonts), Icons `lucide-react` mit `strokeWidth={1.75}` |
| Engine | `src/engine/`: reine TypeScript-Logik ohne I/O (Planung, Neuplanung, Rangliste), läuft im Browser und im Worker |
| Admin-Login | Cloudflare Access (Team `dawn-meadow-1268.cloudflareaccess.com`), der Worker prüft das JWT selbst (`src/worker/access.ts`, Vorlage aus `vereinswebsite/events`) |
| Eingabe vor Ort | geheimer Link + 6-stellige PIN je Turnier, danach Sitzungs-Cookie (24 h, `HttpOnly`, `SameSite=Strict`, Pfad nur für dieses Turnier) |
| Event-Anmeldungen | Service Binding mit RPC zum Worker `pcf-events` (Repo `vereinswebsite`, `events/src/rpc.ts`), Binding `EVENTS`, Einstiegspunkt `EventsRpc`; lokal Testdaten (`src/worker/events.ts`) |
| Tests | vitest (Engine, Admin-Logik), Playwright gegen `wrangler dev` (ganzer Turniertag, Screenshots 1280/390 px, Prüfung auf waagerechtes Scrollen) |
| Deploy | `.github/workflows/deploy.yml`: Tests bei jedem PR, bei Push auf `master` Migrationen, Deploy, Smoke-Test `/api/health` |

**Warum dieser Stack (Dezember 2026):** Ein Worker wie bei den Events (Mail und Cron gehen nicht mit Pages Functions; hier nur Cron, aber gleiches Muster). React-SPA statt TanStack Start wie in der Liga, weil die App fast nur aus interaktiven Ansichten besteht, kein SEO braucht und bis zum Winter-Americano (19.12.2026) stabil sein musste. Die Planungs-Logik der alten Einzeldatei-App wurde übernommen (portiert und getestet), alles andere neu gebaut.

## Befehle

```bash
npm ci --legacy-peer-deps      # --legacy-peer-deps: sonst bricht npm bei wrangler/vitest ab
npm run db:migrate             # lokale D1 (.wrangler/state)
npm run preview                # Build + wrangler dev auf http://localhost:8787 (App und API)
npm run dev                    # nur Frontend mit Hot Reload auf :5173 (braucht zusätzlich npm run dev:worker)
npm run typecheck && npm test && npm run build    # Pflicht vor jedem Commit
npm run test:e2e               # Browser-Tests; in der Cloud-Sitzung mit PW_CHROMIUM=/opt/pw-browsers/chromium
```

- Lokal ist der Admin ohne Access offen (`dev@localhost`), die Event-Anmeldungen kommen aus Testdaten (`winter-americano-2026` mit 41 Personen). `POST /api/dev/events-variant {"variant":2}` simuliert Abmeldungen, Nachrücken und eine Level-Änderung (nur außerhalb von production).
- Header `X-Test-Now` verstellt die Uhr des Workers (nur außerhalb von production).
- Screenshots der Browser-Tests landen in `test-results/screens/` (nicht eingecheckt).

## Aufbau

```
src/
  engine/              reine Logik, getestet in test/engine.test.ts
    types.ts           Datenmodell (Minuten seit Mitternacht, Gruppen, Zeitfenster, Plan, Ergebnis)
    geometry.ts        Zeitfenster → Runden, gesperrte Zeiten, ab/bis
    solver.ts          Paarung einer Runde (gierig + lokale Suche, deterministisch über den Seed)
    plan.ts            Gesamtplan, Court-Zuteilung „ausgleich“/„wechsel“, Neuplanung, Verschieben, Status
    ranking.ts         Rangliste (Gesamtpunkte bzw. Punktequote, direkter Vergleich, Los), Plausibilität
    schedule.ts        Zeitleiste über alle Gruppen, Spielplan einer Person, Suche
    groups.ts          Gruppenvorschlag nach Level, Geschlechterverteilung
    config.ts          Vorlagen, Import/Export (auch Format der alten App), Prüfung, Schnellerfassung
    templates.ts       Formate „Gruppen im Wechsel“ (Winter) und „Klassisch“
  worker/
    index.ts           fetch: /api/* → routes.ts, sonst Static Assets; scheduled: Speicherfrist
    routes.ts          alle Routen (Übersicht oben in der Datei)
    store.ts           D1-Zugriff: Turniere, Ergebnisse mit Verlauf und Konfliktprüfung, PIN, Sitzungen
    access.ts          Prüfung des Cloudflare-Access-JWT
    events.ts          RPC zu pcf-events, Testdaten für lokal
    retention.ts       Speicherfrist 5 Jahre nach dem Turniertag (Cron 2:45 UTC)
  shared/              Typen zwischen Worker und App (api.ts) und der RPC-Vertrag (events.ts)
  app/
    App.tsx            Seiten: /, /admin, /admin/t/:id?tab=…, /eingabe/:token, /live/:token
    ui.tsx             CI-Bausteine: Button, Card, Notice, Field, Badge, Dialog, Tabs, CourtLines
    sync.ts            Abfragen mit ?rev= (nur Neues), Warteschlange für Ergebnisse im Gerät, Konflikte
    components/        EntryBoard (Eingabe), Views (Spielplan, Rangliste, Person, Suche), Layout, QrCode
    admin/             logic.ts (Import, Abgleich, Neuplanung; getestet), Tabs des Turniers, useAdminDoc
    pages/             Startseite, Admin-Liste, Turnier, Eingabe, Live
public/                Logos (aus vereinswebsite/src/assets/logos), sw.js (Offline), _headers (noindex, Sicherheit)
migrations/            D1-Schema
e2e/                   Playwright-Durchlauf
docs/einrichtung.md    Dashboard- und GitHub-Schritte für Fabio
```

## Datenmodell (D1)

- `tournament`: Stammdaten, `config` (Gruppen, Personen, Zeitfenster) und `plan` als JSON, weil die Engine sie als Ganzes liest und schreibt. `version` schützt vor gleichzeitigem Bearbeiten im Admin (409 bei Konflikt), `revision` steigt bei jeder Änderung, damit Geräte mit `?rev=` nur Neues abholen. Dazu Eingabe-Token, PIN, Sperre nach 5 Fehlversuchen (10 Min.), Live-Token.
- `result`: ein Ergebnis je Match mit Besetzung (`players`) und `version`. Ein Ergebnis zählt nur, wenn die Besetzung zum aktuellen Plan passt (nach einer Neuplanung wichtig). Speichern mit `baseVersion`: Hat inzwischen jemand anderes einen anderen Wert gespeichert, kommt ein Konflikt zurück, die Person entscheidet.
- `result_history`: jede Eingabe, Korrektur und Löschung (wer, wann).
- `entry_session`: angemeldete Eingabe-Geräte (nur SHA-256 des Cookies).
- `audit_log`: Admin-Aktionen.

Personen sind pro Turnier gespeichert: Name, Level, Geschlecht, `registrationId` (Verbindung zur Anmeldung), `ab`/`bis`. Keine E-Mail-Adressen, keine Telefonnummern. Eingabe und Live-Ansicht bekommen nur Namen (`sharedDoc` in `routes.ts`).

## Regeln

- Engine bleibt rein (kein `fetch`, kein `Date.now()` außer dem Zeitlimit der Suche). Neue Logik dort mit Tests in `test/engine.test.ts`.
- Gespielte Runden werden nie neu gepaart. Neuplanung beginnt nach der letzten Runde mit Ergebnis und, am Turniertag, nach der letzten Runde, die laut Uhr begonnen hat (`defaultReplanFrom`).
- Ergebnisse nie still überschreiben (Konfliktprüfung in `store.saveResult`, Auflösung in `sync.ts`).
- Design nur über `ui.tsx` und die Tokens in `styles.css`: Lavendel nur als Fläche, Neon nur auf dunklem Grund, Buttons mindestens 44 px mit Verb vorn, Hinweisboxen mit Statuswort, Felder mit sichtbarem Label und „Fehler: …“, Text unter 16 px nur in Badges. Mobil zuerst prüfen (390 px, kein waagerechtes Scrollen).
- Ändern sich die Tokens in `vereinswebsite/src/styles/global.css`, `src/app/styles.css` nachziehen.
- Ändert sich der RPC-Vertrag (`src/shared/events.ts`), zuerst den PR im Repo `vereinswebsite` (`events/src/rpc.ts`) mergen, dann hier.
- Speichert die App neue Arten von Personendaten oder ändert sich die Frist, die Datenschutzerklärung der Vereinsseite (`vereinswebsite/src/pages/datenschutz.astro`) im selben Zug anpassen (Vorstand prüft).
- Vor jedem PR: `npm run typecheck && npm test && npm run build`, `npm run test:e2e`, Screenshots ansehen (Desktop 1280, Mobil 390).

## Entscheidungen (Dezember 2026, Fabio)

- Neu aufgebaut auf Workers + D1 (EU); Timer und „Anzeige öffnen“ der alten App sind entfallen. Alle übrigen Funktionen bleiben: Zeitfenster, gesperrte Zeiten, Kommen/Gehen mit Uhrzeit, faire Court-Zuteilung, Neuplanung, Verschieben/Verkürzen, Rangliste mit Wertungsmodus, Suche, Ergebnis-Verlauf, Import/Export.
- Neu: Zuteilung „Gruppen im Wechsel“ (Winter-Format: A, B, C reihum auf allen Courts), Teams nach Level ausgleichen (optional), Gruppenvorschlag nach Level.
- Ergebniseingabe vor Ort über **Link mit PIN** (QR-Code), im Admin jederzeit sperrbar oder neu erzeugbar.
- **Öffentliche Live-Ansicht**, pro Turnier vom Admin frei- und wieder abschaltbar, nur Namen und Ergebnisse, `noindex`.
- **Speicherfrist 5 Jahre** nach dem Turniertag (wie bei den Event-Anmeldungen), automatisch per Cron.
- Schnittstelle zu den Anmeldungen über **Service Binding mit RPC** (Datenhoheit beim Events-Worker, nicht öffentlich, keine Tokens).

## Stand und offene Punkte

- **Dezember 2026:** Neuaufbau als PR. D1 `pcf-americano` angelegt (ID in `wrangler.jsonc`), Repo-Secrets gesetzt (8.12.). Offen für Fabio: Access-Anwendung (AUD an Claude, kommt nach `ACCESS_AUD` in `wrangler.jsonc`), Domain americano.padelclub-freiburg.de von der alten App lösen (`docs/einrichtung.md`).
- **Cloudflare Workers Builds:** Der Worker `pcf-americano-app` ist mit diesem Repo verbunden und baut bei jedem Push (schlägt fehl, Name passt nicht). Fabio trennt die Verbindung im Dashboard (`docs/einrichtung.md`, Schritt 4); deployt wird nur über Actions.
- **PR im Repo `vereinswebsite`:** `EventsRpc` im Worker `pcf-events` und Abschnitt zur Turnier-App in der Datenschutzerklärung. Bis er gemergt ist, zeigt der Import einen Hinweis; Personen lassen sich dann von Hand oder per Schnellerfassung eintragen.
- **Winter-Americano 19.12.2026:** nach der Losung (12.12.) Import mit echten Daten testen, Probelauf auf dem Handy bis 17.12., ab 18.12. keine Änderungen mehr.
- Ideen für später: Anzeige für einen Bildschirm am Court, Mail mit Spielplan an Teilnehmende, Statistiken über mehrere Turniere.
