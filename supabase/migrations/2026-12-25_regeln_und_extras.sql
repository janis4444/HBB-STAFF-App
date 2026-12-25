-- Ticket-Regeln, Zusatzangaben, Fotos, Krankmeldung, Kalender-Abo, Checklisten.
-- Ergänzt nur; bestehende Daten bleiben unverändert. Kann gefahrlos mehrfach laufen.
alter table staff.ticket_categories add column if not exists rules text not null default '{}';
alter table staff.tickets add column if not exists fields text not null default '[]';
alter table staff.users add column if not exists cal_token text not null default '';
create unique index if not exists users_cal_token on staff.users (cal_token) where cal_token <> '';

alter table staff.leave_requests drop constraint if exists leave_requests_type_check;
alter table staff.leave_requests add constraint leave_requests_type_check check (type in ('vacation','unpaid','sick'));

create table if not exists staff.ticket_photos (
  id int generated always as identity primary key,
  ticket_id int not null references staff.tickets(id) on delete cascade,
  data text not null,
  created_at text not null default staff.now_text()
);
create index if not exists ticket_photos_ticket on staff.ticket_photos(ticket_id);

create table if not exists staff.checklists (
  id int generated always as identity primary key,
  name text not null, location text not null default '', items text not null default '[]',
  active int not null default 1, sort int not null default 0
);
create table if not exists staff.checklist_checks (
  checklist_id int not null references staff.checklists(id) on delete cascade,
  date text not null, item_id text not null,
  user_id int references staff.users(id) on delete set null,
  user_name text not null, at text not null default staff.now_text(),
  primary key (checklist_id, date, item_id)
);
create index if not exists checklist_checks_user on staff.checklist_checks(user_id);

alter table staff.ticket_photos enable row level security;
alter table staff.checklists enable row level security;
alter table staff.checklist_checks enable row level security;

-- Termin-Kategorien behalten ihren Wunschtermin; Wartung: Ort ist Pflicht, nur HR schließt
update staff.ticket_categories set rules = '{"wish":"opt"}' where kind = 'appointment' and rules = '{}';
update staff.ticket_categories set rules = '{"place":"req","empClose":false}' where name ilike '%wartung%' and rules = '{}';
