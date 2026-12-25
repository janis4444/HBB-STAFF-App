# HBB Staff

Mitarbeiter-App, HR-Planer und Ticketsystem. Läuft komplett auf **Cloudflare Workers** (Seite und API) und **Supabase** (Datenbank).

## Einrichten
1. **Supabase:** neues Projekt anlegen (Region Frankfurt), im SQL Editor `supabase/schema.sql` einmal ausführen.
2. Unter **Connect → Direct connection** (Port 5432) die Verbindungs-URL kopieren und das Datenbank-Passwort einsetzen.
3. **Cloudflare → Hyperdrive → Create → Connect to public database:** diese URL eintragen und **Caching ausschalten** (sonst sind Daten und Anmeldungen veraltet). Die Hyperdrive-ID in `wrangler.jsonc` eintragen.
4. **Cloudflare:** Workers & Pages → Create → Import a repository → dieses Repo. Deploy-Befehl: `npx wrangler deploy`.
5. Beim Worker unter **Settings → Variables and Secrets** das *Secret* `INIT_HR_PASSWORD` anlegen (Startpasswort für den ersten HR-Zugang).
6. Seite öffnen, als `admin` mit dem Startpasswort anmelden, eigenes Passwort wählen. Danach kann `INIT_HR_PASSWORD` gelöscht werden.

Niemals die Datenbank-URL oder Passwörter ins Repo schreiben.

## Aktualisieren
Neue Dateien in `supabase/migrations/` vor dem Veröffentlichen einmal im Supabase SQL Editor ausführen (nicht nötig bei einer Neuinstallation, dort steckt alles in `schema.sql`).

## Aufbau
| Datei | Inhalt |
|---|---|
| `public/mitarbeiter.*` | Mitarbeiter-App |
| `public/hr.*`, `public/hr-settings.js` | HR-Bereich und Einstellungen |
| `public/tickets.js` | Tickets für beide Ansichten |
| `src/app.js` | Anmeldung, Rechte, Schichtplanung |
| `src/tickets.js` | Tickets und Regeln je Kategorie |
| `src/extras.js` | Konfiguration, Checklisten, Kalender-Abo |
| `supabase/schema.sql` | Datenbank (eigenes Schema `staff`, nicht über die Supabase-API erreichbar) |

Daten aus der alten App: dort „Sicherung herunterladen“, hier unter **Einstellungen → Daten & Sicherung** einspielen (maximal 100 Mitarbeiter auf einmal; alle bekommen neue Startpasswörter).
