# Einrichtung im Cloudflare-Dashboard und auf GitHub

Schritt-für-Schritt für Fabio. Claude Code hat keinen Cloudflare-Zugang; was hier steht, geht nur im Browser. Werte, die Claude braucht, sind **fett** markiert: Schick sie einfach in den Chat, Claude trägt sie in `wrangler.jsonc` ein.

**Reihenfolge:** Schritte 1, 2 und 3 jederzeit. Danach bekommt Claude die D1-ID und den AUD-Wert. Schritt 4 direkt vor dem Merge des PRs, Schritt 5 nach dem Merge.

**Stand 8.12.2026:** Schritt 1 erledigt (D1-ID `3198a082-1d22-4f8e-83a8-26fe55fe3b80` steht in `wrangler.jsonc`), Schritt 2 erledigt (Repo-Secrets). Schritt 3 erledigt (AUD in `wrangler.jsonc`), Domain gelöst. Offen: Workers Builds von `pcf-americano-app` trennen (Schritt 4), Merge, Schritt 5.

Die App bleibt unter der bisherigen Adresse **americano.padelclub-freiburg.de**.

## 1. D1-Datenbank anlegen

1. Cloudflare-Dashboard → **Storage & Databases** → **D1 SQL Database** → **Create Database**.
2. Name: `pcf-americano`.
3. Unter **Location** die **Jurisdiction „European Union (EU)“** wählen (wie bei `pcf-events` und der Liga).
4. **Create** klicken.
5. **Database ID** kopieren (sieht aus wie `b424051d-3eb8-44c8-9c22-3ca59f5eef8f`) → **an Claude schicken**.

Die Tabellen legt der Workflow beim ersten Deploy selbst an (`migrations/`).

## 2. API-Token und Repository-Secrets

Die Secrets gelten nur für ein Repo, deshalb braucht dieses Repo eigene.

1. Dashboard → oben rechts Profil → **My Profile** → **API Tokens** → **Create Token** → **Custom token**.
2. Name: `GitHub Actions Americano-App`.
3. Berechtigungen:
   - Account · **Workers Scripts** · Edit
   - Account · **D1** · Edit
   - Account · **Account Settings** · Read
   - Zone · **Workers Routes** · Edit
   - Zone · **DNS** · Edit (für die eigene Domain des Workers)
4. Account Resources: das Vereinskonto. Zone Resources: **Specific zone** → `padelclub-freiburg.de`.
5. Token erstellen und kopieren (wird nur einmal angezeigt).
6. Die **Account ID** steht im Dashboard rechts auf der Übersichtsseite (oder unter Workers & Pages).
7. GitHub → Repo `padelclubFreiburg/Americano-App` → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**:
   - `CLOUDFLARE_API_TOKEN` = Token aus Punkt 5
   - `CLOUDFLARE_ACCOUNT_ID` = Account ID

## 3. Cloudflare Access für den Admin

Der Admin (`/admin`) und seine API (`/api/admin/…`) stehen hinter einer eigenen Access-Anwendung. Der Worker prüft das Access-Token zusätzlich selbst.

1. **Zero Trust** → **Access** → **Applications** → **Add an application** → **Self-hosted** (bzw. „Public DNS“).
2. Name: `PCF Turnier Admin`. Session Duration: `24 hours`.
3. **Public hostnames**, zwei Einträge:
   - Subdomain `americano`, Domain `padelclub-freiburg.de`, Path `admin`
   - Subdomain `americano`, Domain `padelclub-freiburg.de`, Path `api/admin`
4. **Policy:** Name „Vorstand“, Action **Allow**, Include → **Emails** → deine Adresse und Dinos Adresse.
5. Login methods: **One-time PIN** (wie bei den Events).
6. Speichern. In der Anwendung unter **Overview/Basic information** den **Application Audience (AUD) Tag** kopieren → **an Claude schicken**.

Eingabe-Link (`/eingabe/…`) und Live-Ansicht (`/live/…`) bleiben bewusst außerhalb von Access: Sie sind über den geheimen Link und bei der Eingabe zusätzlich über die PIN geschützt.

## 4. Alte App von der Domain lösen (direkt vor dem Merge)

`americano.padelclub-freiburg.de` hängt noch an der alten App (Pages-Projekt `americano-turnier` oder Worker `pcf-americano-app`). Der neue Worker `pcf-americano` übernimmt die Domain selbst, dafür muss sie frei sein.

1. **Falls du alte Turniere behalten willst:** in der alten App „Turniere“ → „Alle exportieren“. Die Daten liegen nur in deinem Browser und sind nach dem Umzug dort nicht mehr erreichbar. Die JSON-Datei lässt sich in der neuen App unter „Datei importieren“ wieder einlesen (ohne Ergebnisse).
2. **Workers & Pages** → das Projekt, an dem die Domain hängt (`americano-turnier` oder `pcf-americano-app`) → **Custom domains** bzw. **Settings → Domains & Routes** → `americano.padelclub-freiburg.de` → **Remove**.
3. **DNS** (Zone `padelclub-freiburg.de`) → Eintrag `americano` löschen, falls er noch da ist.
4. Jetzt den PR mergen. Der Workflow legt die Domain für den Worker neu an (DNS-Eintrag und Zertifikat macht Cloudflare).

**Automatische Builds von Cloudflare abschalten:** Der Worker `pcf-americano-app` ist mit diesem Repo verbunden (Workers Builds) und baut bei jedem Push, das schlägt mit dem neuen Aufbau fehl („Workers Builds: pcf-americano-app“ im PR). Deployt wird jetzt nur noch über GitHub Actions. Deshalb: **Workers & Pages** → `pcf-americano-app` → **Settings** → **Builds** → Repository **trennen (Disconnect)**. Hängt dort keine Domain mehr, kannst du den Worker danach löschen, ebenso das alte Pages-Projekt.

## 5. Nach dem Merge prüfen

0. Starten die Tests in einem PR nicht (keine Prüfung „Turnier-App“ unten im PR), steht im PR oder unter **Actions** meist „Approve workflows to run“: einmal auf **Approve and run** klicken. Workflows von Claude brauchen je nach Repo-Einstellung diese Freigabe.
1. GitHub → **Actions** → Lauf „Turnier-App“ muss grün sein (Test, dann Deploy).
2. `https://americano.padelclub-freiburg.de/api/health` zeigt `"version"` = Merge-Commit.
3. `https://americano.padelclub-freiburg.de/admin` → Access-Login per Einmalcode → Turnierliste.
4. „Turnier anlegen“ → Event „Winter-Americano 2026“ wählen. Kommt dort ein Hinweis, dass die Event-Anmeldungen nicht erreichbar sind, fehlt noch der PR im Repo `vereinswebsite` (Schnittstelle `EventsRpc`).

## Schnittstelle zu den Event-Anmeldungen

Die App liest die Anmeldungen über ein **Service Binding mit RPC** direkt beim Worker `pcf-events` (Binding `EVENTS`, Einstiegspunkt `EventsRpc`). Dafür ist im Dashboard nichts einzurichten: Beide Worker liegen im selben Konto, das Binding steht in `wrangler.jsonc`. Es muss nur der passende PR im Repo `vereinswebsite` gemergt sein (dort kommt `events/src/rpc.ts` dazu). Übergeben werden Name, Geschlecht, Level, Status und Rang, keine E-Mail-Adressen und keine Telefonnummern.
