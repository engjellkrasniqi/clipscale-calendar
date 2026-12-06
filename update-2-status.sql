-- Update: adds the status checklist (Assigned → Ongoing → Ready to publish). Run once in Supabase → SQL Editor.
alter table entries add column if not exists status text not null default 'assigned'
  check (status in ('assigned','ongoing','ready'));

create or replace function client_schedule(token uuid, from_date date, to_date date)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'client', (select json_build_object('name', c.name, 'color', c.color) from clients c where c.share_token = token),
    'entries', coalesce((
      select json_agg(json_build_object('id', e.id, 'date', e.date, 'person', p.name, 'note', e.note, 'status', e.status) order by e.date, p.name)
      from entries e join clients c on c.id = e.client_id join people p on p.id = e.person_id
      where c.share_token = token and e.date between from_date and to_date
    ), '[]'::json)
  );
$$;
revoke all on function client_schedule(uuid, date, date) from public;
grant execute on function client_schedule(uuid, date, date) to anon, authenticated;
