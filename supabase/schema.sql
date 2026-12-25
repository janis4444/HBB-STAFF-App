-- HBB Staff: einmal komplett im Supabase SQL Editor ausführen (neues Projekt).
-- Alles liegt im Schema "staff". Es wird NICHT über die Supabase-API veröffentlicht;
-- nur der Cloudflare Worker greift per Datenbankverbindung darauf zu.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists staff;
revoke all on schema staff from public;

create or replace function staff.now_text() returns text language sql stable as
$$ select to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') $$;

create table staff.users (
  id int generated always as identity primary key,
  username text not null,
  name text not null,
  role text not null check (role in ('hr','emp')),
  pw_hash text not null,
  must_change int not null default 1,
  profile text not null default '{}',
  personal text not null default '{}',
  personal_req text not null default '',
  personal_req_at text not null default '',
  created_at text not null default staff.now_text()
);
create unique index users_name on staff.users (lower(username));

create table staff.shifts (
  id int generated always as identity primary key,
  user_id int not null references staff.users(id) on delete cascade,
  date text not null, start_time text not null, end_time text not null,
  brk_start text not null default '', brk_end text not null default '',
  area text not null default '', note text not null default '',
  absence text not null default '',
  offered int not null default 0, offer_note text not null default '', swap_to int not null default 0,
  pub text not null default '', dirty int not null default 0, deleted int not null default 0,
  updated_by int, updated_at text not null default staff.now_text()
);
create index shifts_user_date on staff.shifts(user_id, date);
create index shifts_date on staff.shifts(date);

create table staff.sessions (
  token_hash text primary key,
  user_id int not null references staff.users(id) on delete cascade,
  expires double precision not null
);
create table staff.login_fails (k text primary key, n int not null, until double precision not null);

create table staff.availability (
  user_id int not null references staff.users(id) on delete cascade,
  date text not null,
  status text not null check (status in ('full','part','none')),
  start_time text not null default '', end_time text not null default '', note text not null default '',
  updated_at text not null default staff.now_text(),
  primary key (user_id, date)
);
create table staff.swaps (
  id int generated always as identity primary key,
  shift_id int, date text not null, start_time text not null, end_time text not null,
  from_name text not null, to_name text not null, by_name text not null default '',
  at text not null default staff.now_text()
);
create table staff.notices (
  id int generated always as identity primary key,
  title text not null, body text not null default '', level text not null default 'info',
  location text not null default '', starts text not null default '', ends text not null default '',
  pinned int not null default 0, created_by text not null default '',
  updated_at text not null default staff.now_text()
);
create table staff.notice_reads (
  notice_id int not null references staff.notices(id) on delete cascade,
  user_id int not null references staff.users(id) on delete cascade,
  primary key (notice_id, user_id)
);
create table staff.leave_requests (
  id int generated always as identity primary key,
  user_id int not null references staff.users(id) on delete cascade,
  type text not null check (type in ('vacation','unpaid')),
  date_from text not null, date_to text not null, note text not null default '',
  status text not null default 'pending', hr_note text not null default '',
  decided_by text not null default '', decided_at text not null default '',
  created_at text not null default staff.now_text()
);
create table staff.settings (key text primary key, value text not null);
create table staff.open_shifts (
  id int generated always as identity primary key,
  date text not null, start_time text not null, end_time text not null,
  brk_start text not null default '', brk_end text not null default '',
  area text not null default '', location text not null default '', note text not null default '',
  created_by text not null default '', created_at text not null default staff.now_text()
);
create index open_shifts_date on staff.open_shifts(date);
create table staff.open_requests (
  open_id int not null references staff.open_shifts(id) on delete cascade,
  user_id int not null references staff.users(id) on delete cascade,
  at text not null default staff.now_text(),
  primary key (open_id, user_id)
);

-- ===== Tickets =====
create table staff.ticket_categories (
  id int generated always as identity primary key,
  name text not null, icon text not null default '🎫',
  kind text not null default 'issue' check (kind in ('issue','appointment')),
  presets text not null default '[]', sort int not null default 0, active int not null default 1
);
create table staff.ticket_tags (
  id int generated always as identity primary key,
  name text not null, c int not null default 0
);
create table staff.tickets (
  id int generated always as identity primary key,
  user_id int not null references staff.users(id) on delete cascade,
  category_id int references staff.ticket_categories(id) on delete set null,
  title text not null, body text not null default '',
  status text not null default 'open' check (status in ('open','progress','waiting','done')),
  priority text not null default 'normal' check (priority in ('normal','high')),
  place text not null default '',
  assignee_id int references staff.users(id) on delete set null,
  tags text not null default '[]',
  wish_date text not null default '', wish_time text not null default '',
  appt_date text not null default '', appt_time text not null default '',
  emp_unread int not null default 0, hr_unread int not null default 1,
  created_at text not null default staff.now_text(),
  updated_at text not null default staff.now_text()
);
create index tickets_user on staff.tickets(user_id);
create table staff.ticket_messages (
  id int generated always as identity primary key,
  ticket_id int not null references staff.tickets(id) on delete cascade,
  author_id int references staff.users(id) on delete set null,
  author_name text not null, author_role text not null,
  body text not null, internal int not null default 0, system int not null default 0,
  created_at text not null default staff.now_text()
);
create index ticket_messages_ticket on staff.ticket_messages(ticket_id);

insert into staff.ticket_categories (name, icon, kind, presets, sort) values
  ('Wartung & Defekte', '🔧', 'issue', '["Glühbirne kaputt","Heizkörper plätschert","Tür oder Schloss defekt","Gerät defekt"]', 1),
  ('Material & Reinigung', '🧽', 'issue', '["Reinigungsmittel leer","Verbrauchsmaterial nachbestellen"]', 2),
  ('Mitarbeiterkleidung', '👕', 'appointment', '["Mitarbeiterkleidung beantragen","Kleidung umtauschen"]', 3),
  ('Austritt & Rückgabe', '📦', 'appointment', '["Gegenstände bei Austritt abgeben","Schlüssel zurückgeben"]', 4),
  ('Lohn & Personal', '🗂️', 'issue', '["Frage zur Abrechnung","Bescheinigung benötigt"]', 5),
  ('Sonstiges', '💬', 'issue', '[]', 6);
insert into staff.ticket_tags (name, c) values ('Dringend', 3), ('Sicherheit', 1), ('Idee', 4);

-- ===== Erweiterungen (siehe migrations/) =====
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

-- Zweite Sicherung: selbst bei versehentlicher Freigabe des Schemas bleibt alles gesperrt.
do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'staff' loop
    execute format('alter table staff.%I enable row level security', t.tablename);
  end loop;
end $$;
