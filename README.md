# Turnier-App des Padel Club Freiburg e.V.

Americano-Turniere planen und durchführen: Anmeldungen übernehmen, Gruppen nach Level, Spielplan, Ergebniseingabe vor Ort (auch offline), Rangliste und Live-Ansicht. Läuft als Cloudflare Worker mit D1 unter https://americano.padelclub-freiburg.de.

- Aufbau, Befehle, Regeln und Entscheidungen: [`CLAUDE.md`](CLAUDE.md)
- Einrichtung in Cloudflare und GitHub: [`docs/einrichtung.md`](docs/einrichtung.md)

```bash
npm ci --legacy-peer-deps
npm run db:migrate
npm run preview        # http://localhost:8787
```

© Padel Club Freiburg e.V.
