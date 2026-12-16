begin;

alter table public.mizan_jamiyyah
  add column if not exists starts_on date;

update public.mizan_jamiyyah
set starts_on = coalesce(
  date_trunc('month', created_at)::date,
  date_trunc('month', next_payment_date)::date
)
where starts_on is null;

alter table public.mizan_jamiyyah
  alter column starts_on set default (date_trunc('month', current_date)::date),
  alter column starts_on set not null;

alter table public.mizan_jamiyyah
  add column if not exists member_names text[] not null default '{}'::text[];

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'mizan_jamiyyah_member_names_limit'
      and conrelid = 'public.mizan_jamiyyah'::regclass
  ) then
    alter table public.mizan_jamiyyah
      add constraint mizan_jamiyyah_member_names_limit
      check (pg_catalog.cardinality(member_names) <= 100);
  end if;
end;
$$;

commit;
