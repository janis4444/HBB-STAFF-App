# HBB Staff

Mitarbeiter-App, HR-Planer und Ticketsystem. Läuft komplett auf **Cloudflare Workers** (Seite und API) und **Supabase** (Datenbank).

## Einrichten
1. **Supabase:** neues Projekt anlegen (Region Frankfurt), im SQL Editor `supabase/schema.sql` einmal ausführen.
2. Unter **Connect → Transaction pooler** (Port 6543) die Verbindungs-URL kopieren und das Datenbank-Passwort einsetzen.
3. **Cloudflare:** Workers & Pages → Create → Import a repository → dieses Repo. Deploy-Befehl: `npx wrangler deploy`.
4. Beim Worker unter **Settings → Variables and Secrets** zwei *Secrets* anlegen:
   - `DATABASE_URL`: die URL aus Schritt 2
   - `INIT_HR_PASSWORD`: ein Startpasswort für den ersten HR-Zugang
5. Seite öffnen, als `admin` mit dem Startpasswort anmelden, eigenes Passwort wählen. Danach kann `INIT_HR_PASSWORD` gelöscht werden.

Niemals `DATABASE_URL` oder Passwörter ins Repo schreiben.

## Aufbau
| Ordner | Inhalt |
|---|---|
| `public/` | Oberfläche (Mitarbeiter, HR, Tickets) |
| `src/app.js` | Anmeldung, Rechte, Schichtplanung |
| `src/tickets.js` | Ticketsystem |
| `supabase/schema.sql` | Datenbank (eigenes Schema `staff`, nicht über die Supabase-API erreichbar) |

Daten aus der alten App: dort „Sicherung herunterladen“, hier unter **Einstellungen → Daten & Sicherung** einfügen (maximal 100 Mitarbeiter auf einmal; alle bekommen neue Startpasswörter).
