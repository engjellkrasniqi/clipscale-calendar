-- Clipscale Team Calendar: run this once in Supabase → SQL Editor → New query → Run.

create extension if not exists pgcrypto;

-- Who is on the team (can sign in and edit). Add your team's emails at the bottom.
create table if not exists team_members (
  email text primary key
);

create table if not exists people (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 80),
  created_at timestamptz default now()
);

create table if not exists clients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 80),
  color text not null default '#3b82f6' check (color ~ '^#[0-9a-fA-F]{6}$'),
  share_token uuid not null default gen_random_uuid() unique,
  created_at timestamptz default now()
);

create table if not exists entries (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  person_id uuid not null references people(id) on delete cascade,
  client_id uuid not null references clients(id) on delete cascade,
  note text check (note is null or length(note) <= 120),
  created_at timestamptz default now()
);
create index if not exists entries_date_idx on entries(date);

-- True when the signed-in user's email is on the team list.
create or replace function is_team() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_members where lower(email) = lower(auth.jwt() ->> 'email'));
$$;

alter table team_members enable row level security;
alter table people  enable row level security;
alter table clients enable row level security;
alter table entries enable row level security;

drop policy if exists team_all on people;
drop policy if exists team_all on clients;
drop policy if exists team_all on entries;
drop policy if exists team_read on team_members;
create policy team_all on people  for all to authenticated using (is_team()) with check (is_team());
create policy team_all on clients for all to authenticated using (is_team()) with check (is_team());
create policy team_all on entries for all to authenticated using (is_team()) with check (is_team());
create policy team_read on team_members for select to authenticated using (is_team());

-- Client view: anyone holding a client's private link sees only that client's schedule.
create or replace function client_schedule(token uuid, from_date date, to_date date)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'client', (select json_build_object('name', c.name, 'color', c.color) from clients c where c.share_token = token),
    'entries', coalesce((
      select json_agg(json_build_object('id', e.id, 'date', e.date, 'person', p.name, 'note', e.note) order by e.date, p.name)
      from entries e join clients c on c.id = e.client_id join people p on p.id = e.person_id
      where c.share_token = token and e.date between from_date and to_date
    ), '[]'::json)
  );
$$;
revoke all on function client_schedule(uuid, date, date) from public;
grant execute on function client_schedule(uuid, date, date) to anon, authenticated;

-- Give a client a new link (the old one stops working).
create or replace function reset_client_link(cid uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid := gen_random_uuid();
begin
  if not is_team() then raise exception 'not allowed'; end if;
  update clients set share_token = t where id = cid;
  return t;
end $$;
revoke all on function reset_client_link(uuid) from public;
grant execute on function reset_client_link(uuid) to authenticated;

-- >>> EDIT THIS: the emails of everyone on your team who should be able to edit.
insert into team_members (email) values
  ('engjellkrasniqi@clipscale.studio'),
  ('artibrahimi@clipscale.studio')
on conflict do nothing;
