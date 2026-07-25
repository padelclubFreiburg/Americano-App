# Americano Turnier-App

Single-file Web-App zur Durchführung von Padel-Americano-Turnieren (Padel Club Freiburg). Kein Backend, kein Build-Step — `index.html` + `sw.js` sind die gesamte App.

## Lokal starten

Nicht per Doppelklick öffnen (`file://` wird von der App aktiv erkannt und blockiert, siehe §1 der Spezifikation). Stattdessen einen einfachen lokalen Server verwenden:

```bash
python -m http.server 8420
```

Dann `http://localhost:8420/` im Browser öffnen. Die Anzeige-Ansicht wird über den Button "Anzeige öffnen" in der Steuer-Ansicht geöffnet (nicht manuell per `?view=display` in einem zweiten Tab, sonst fehlt die `window.opener`-Beziehung für die direkte Fenster-Synchronisation).

## Deployment (Cloudflare Pages)

```bash
npx wrangler login
npx wrangler pages deploy . --project-name=americano-turnier
```

Die App braucht `https://` als Betriebsmodus (siehe §1) — `localStorage` und die Service-Worker-Registrierung sind darauf ausgelegt.

## Turnier anlegen

- Über die Steuer-Ansicht: "Turniere" -> "+ Neues Turnier" -> im Setup Gruppen, Spieler (Schnellerfassung-Textarea), Courts und Timeslots eintragen.
- Oder per Import: `tournament.example.json` in diesem Ordner zeigt die volle Konfigurationsstruktur (mehrere Gruppen, überlappende Timeslots, blockiertes Fenster, `ab`/`bis`-Spieler) und kann über "Turniere" -> "Importieren…" geladen werden.

## Architektur

Siehe den Bau-Plan (`C:\Users\fabios\.claude\plans\americano-turnier-app-bau-prompt-linked-sparkle.md`) für die vollständige Architektur-Dokumentation: Engine-Datenmodell, Algorithmen (§5/§6/§9), UI-Modulaufbau, Build-Reihenfolge.

Kurzüberblick der `index.html`-Struktur:

- `<script id="engine">` — reine Scheduling-/Pairing-/Replanning-/Ranking-Logik (`window.Engine`), keine I/O.
- `<script id="mod-store">` — `localStorage`-Persistenz, Mehrturnier-Verwaltung, Export/Import.
- `<script id="mod-state">` — aktiver Turnierzustand + Pub/Sub.
- `<script id="mod-sync">` — `window.open`/`postMessage`-Protokoll zwischen Steuer- und Anzeige-Fenster (BroadcastChannel als Beschleuniger).
- `<script id="mod-timer">` — isolierter, zeitstempelbasierter Countdown (idle/running), ohne Verknüpfung zu Runden- oder Wechselzeit-Logik.
- `<script id="mod-views-*">` — die einzelnen Bildschirme (Turniere, Setup, Master-Übersicht, Anzeige, Timer, Ergebniseingabe, Rangliste, Spielersuche).

## Tests

Die Engine-Kernformeln (§5/§6/§9) sind gegen die normativen Kontrollbeispiele der Spezifikation verifiziert (Node-Testskript, nicht Teil der ausgelieferten App — die App selbst braucht kein Node.js zur Laufzeit).
