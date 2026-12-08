-- Grundschema der Americano-App (CLAUDE.md, „Datenmodell“).
-- Zeiten als UTC-ISO-Text. Konfiguration (Gruppen, Personen, Zeitfenster) und Plan stehen als JSON
-- am Turnier, weil die Engine sie als Ganzes liest und schreibt. Ergebnisse stehen je Match in
-- einer eigenen Zeile, damit Eingabe vor Ort und Admin sich nicht gegenseitig überschreiben.

CREATE TABLE tournament (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  -- Turniertag YYYY-MM-DD; danach richtet sich die Speicherfrist (5 Jahre)
  datum TEXT NOT NULL,
  -- verknüpftes Event im Worker pcf-events (Import der Anmeldungen), optional
  event_id TEXT,
  -- entwurf | geplant | laufend | abgeschlossen (aus Plan und Ergebnissen berechnet)
  status TEXT NOT NULL DEFAULT 'entwurf',
  config TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT '{"groups":{}}',
  -- Zusatzzustand: Planversion, Änderungsmarker, gepinnte Wertungsart
  runtime TEXT NOT NULL DEFAULT '{}',
  -- Version von Konfiguration und Plan (Schutz vor gleichzeitigem Bearbeiten im Admin)
  version INTEGER NOT NULL DEFAULT 1,
  -- steigt bei jeder Änderung (auch Ergebnissen); Geräte fragen damit nur Neues ab
  revision INTEGER NOT NULL DEFAULT 1,
  -- Eingabe vor Ort: geheimer Link-Teil, PIN, an/aus, Sperre nach Fehlversuchen
  entry_token TEXT NOT NULL UNIQUE,
  entry_pin TEXT,
  entry_enabled INTEGER NOT NULL DEFAULT 0,
  pin_failures INTEGER NOT NULL DEFAULT 0,
  pin_locked_until TEXT,
  -- öffentliche Live-Ansicht: geheimer Link-Teil, an/aus
  public_token TEXT NOT NULL UNIQUE,
  public_enabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE INDEX tournament_datum ON tournament (datum);

-- Aktuelles Ergebnis je Match. players = Besetzung bei der Eingabe (team1, team2), damit ein
-- Ergebnis nach einer Neuplanung nicht versehentlich an einer anderen Paarung hängt.
CREATE TABLE result (
  tournament_id TEXT NOT NULL,
  match_id TEXT NOT NULL,
  team1 INTEGER NOT NULL,
  team2 INTEGER NOT NULL,
  players TEXT NOT NULL,
  version INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  PRIMARY KEY (tournament_id, match_id)
);

-- Jede Eingabe und Korrektur (auch Löschen: team1/team2 NULL)
CREATE TABLE result_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id TEXT NOT NULL,
  match_id TEXT NOT NULL,
  team1 INTEGER,
  team2 INTEGER,
  players TEXT,
  version INTEGER NOT NULL,
  actor TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX result_history_match ON result_history (tournament_id, match_id, id);

-- Angemeldete Eingabe-Geräte; id ist der SHA-256 des Cookie-Werts
CREATE TABLE entry_session (
  id TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX entry_session_tournament ON entry_session (tournament_id);

-- Wer hat wann was geändert (Admin-Aktionen, Neuplanung, Freigaben)
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX audit_log_tournament ON audit_log (tournament_id, id);
