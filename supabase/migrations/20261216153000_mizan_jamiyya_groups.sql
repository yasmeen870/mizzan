begin;

create table if not exists public.mizan_jamiyya_groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  owner_name text not null check (pg_catalog.length(pg_catalog.btrim(owner_name)) between 1 and 80),
  title text not null check (pg_catalog.length(pg_catalog.btrim(title)) between 2 and 80),
  monthly_contribution numeric(12, 2) not null check (monthly_contribution > 0 and monthly_contribution <= 1000000),
  starts_on date not null check (starts_on = pg_catalog.date_trunc('month', starts_on)::date),
  stage text not null default 'ongoing' check (stage in ('ongoing', 'completed', 'paused')),
  payout_amount numeric(12, 2) not null check (payout_amount >= 0 and payout_amount <= 1000000),
  next_payment_date date not null,
  completed_payments integer not null default 0 check (completed_payments between 0 and 600),
  total_payments integer not null check (total_payments between 1 and 600),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  check (completed_payments <= total_payments),
  check (next_payment_date >= starts_on)
);

create index if not exists mizan_jamiyya_groups_owner_created_idx
  on public.mizan_jamiyya_groups (owner_id, created_at desc);

create table if not exists public.mizan_jamiyya_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.mizan_jamiyya_groups (id) on delete cascade,
  display_name text not null check (pg_catalog.length(pg_catalog.btrim(display_name)) between 1 and 80),
  role text not null default 'member' check (role in ('organizer', 'member')),
  payout_month date not null check (payout_month = pg_catalog.date_trunc('month', payout_month)::date),
  joined_on date not null default (
    pg_catalog.date_trunc('month', pg_catalog.now() at time zone 'Asia/Riyadh')::date
  ),
  is_owner boolean not null default false,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  unique (id, group_id),
  unique (group_id, payout_month)
);

create unique index if not exists mizan_jamiyya_one_owner_member_idx
  on public.mizan_jamiyya_members (group_id)
  where is_owner;
create index if not exists mizan_jamiyya_members_group_order_idx
  on public.mizan_jamiyya_members (group_id, payout_month, created_at);

create table if not exists public.mizan_jamiyya_payments (
  group_id uuid not null references public.mizan_jamiyya_groups (id) on delete cascade,
  member_id uuid not null,
  cycle_month date not null check (cycle_month = pg_catalog.date_trunc('month', cycle_month)::date),
  amount numeric(12, 2) not null check (amount > 0 and amount <= 1000000),
  status text not null default 'unpaid' check (status in ('paid', 'unpaid')),
  paid_at timestamptz,
  recorded_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  primary key (member_id, cycle_month),
  foreign key (member_id, group_id)
    references public.mizan_jamiyya_members (id, group_id)
    on delete cascade,
  check ((status = 'paid' and paid_at is not null) or (status = 'unpaid' and paid_at is null))
);

create index if not exists mizan_jamiyya_payments_group_cycle_idx
  on public.mizan_jamiyya_payments (group_id, cycle_month, status);

create or replace function public.mizan_can_access_jamiyya(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.mizan_jamiyya_groups g
    where g.id = p_group_id
      and g.owner_id = (select auth.uid())
  );
$$;

create or replace function public.mizan_can_manage_jamiyya(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.mizan_can_access_jamiyya(p_group_id);
$$;

create or replace function public.mizan_validate_jamiyya_member_month()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  group_start date;
  group_owner uuid;
  riyadh_month date := pg_catalog.date_trunc(
    'month',
    pg_catalog.now() at time zone 'Asia/Riyadh'
  )::date;
begin
  select g.starts_on, g.owner_id
    into group_start, group_owner
  from public.mizan_jamiyya_groups g
  where g.id = new.group_id;

  if group_start is null then
    raise exception 'Jamiyya group not found' using errcode = 'P0002';
  end if;

  if tg_op = 'INSERT' then
    if new.is_owner and group_owner = (select auth.uid()) then
      new.joined_on := group_start;
    else
      new.is_owner := false;
      new.joined_on := greatest(group_start, riyadh_month);
    end if;
  end if;

  if new.payout_month < group_start then
    raise exception 'Payout month cannot be before the group start month' using errcode = '22023';
  end if;
  if new.payout_month < new.joined_on then
    raise exception 'Payout month cannot be before the member start month' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists mizan_jamiyya_member_month_valid on public.mizan_jamiyya_members;
create trigger mizan_jamiyya_member_month_valid
  before insert or update
  on public.mizan_jamiyya_members
  for each row execute function public.mizan_validate_jamiyya_member_month();

create or replace function public.mizan_create_jamiyya_group(
  p_title text,
  p_monthly_contribution numeric,
  p_starts_on date,
  p_turn_number integer,
  p_stage text,
  p_payout_amount numeric,
  p_next_payment_date date,
  p_completed_payments integer,
  p_total_payments integer
)
returns table (
  id uuid,
  title text,
  monthly_contribution numeric,
  starts_on date,
  owner_name text,
  turn_number integer,
  stage text,
  payout_amount numeric,
  next_payment_date date,
  completed_payments integer,
  total_payments integer,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  owner_profile record;
  created_group public.mizan_jamiyya_groups;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if pg_catalog.length(pg_catalog.btrim(coalesce(p_title, ''))) < 2
     or pg_catalog.length(pg_catalog.btrim(p_title)) > 80
     or p_monthly_contribution is null
     or p_monthly_contribution <= 0
     or p_monthly_contribution > 1000000
     or p_starts_on is null
     or p_starts_on <> pg_catalog.date_trunc('month', p_starts_on)::date
     or p_turn_number is null
     or p_turn_number < 1
     or p_total_payments is null
     or p_total_payments < 1
     or p_total_payments > 600
     or p_turn_number > p_total_payments
     or p_stage is null
     or p_stage not in ('ongoing', 'completed', 'paused')
     or p_payout_amount is null
     or p_payout_amount < 0
     or p_payout_amount > 1000000
     or p_next_payment_date is null
     or p_next_payment_date < p_starts_on
     or p_completed_payments is null
     or p_completed_payments < 0
     or p_completed_payments > p_total_payments
     or p_completed_payments > 600 then
    raise exception 'Invalid jamiyya group details' using errcode = '22023';
  end if;

  select p.username, p.display_name
    into owner_profile
  from public.profiles p
  where p.id = current_user_id;

  insert into public.mizan_jamiyya_groups (
    owner_id, owner_name, title, monthly_contribution, starts_on, stage,
    payout_amount, next_payment_date, completed_payments, total_payments
  )
  values (
    current_user_id,
    coalesce(nullif(pg_catalog.btrim(owner_profile.display_name), ''), owner_profile.username, 'صاحبة الجمعية'),
    pg_catalog.btrim(p_title),
    p_monthly_contribution,
    p_starts_on,
    p_stage,
    p_payout_amount,
    p_next_payment_date,
    p_completed_payments,
    p_total_payments
  )
  returning * into created_group;

  insert into public.mizan_jamiyya_members (
    group_id, display_name, role, payout_month, joined_on, is_owner
  )
  values (
    created_group.id,
    coalesce(nullif(pg_catalog.btrim(owner_profile.display_name), ''), owner_profile.username, 'صاحبة الجمعية'),
    'organizer',
    (p_starts_on + ((p_turn_number - 1) * interval '1 month'))::date,
    p_starts_on,
    true
  );

  return query
  select created_group.id,
         created_group.title,
         created_group.monthly_contribution,
         created_group.starts_on,
         created_group.owner_name,
         p_turn_number,
         created_group.stage,
         created_group.payout_amount,
         created_group.next_payment_date,
         created_group.completed_payments,
         created_group.total_payments,
         created_group.created_at;
end;
$$;

create or replace function public.mizan_set_jamiyya_payment(
  p_group_id uuid,
  p_member_id uuid,
  p_cycle_month date,
  p_paid boolean
)
returns table (
  group_id uuid,
  member_id uuid,
  cycle_month date,
  amount numeric,
  status text,
  paid_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  group_row public.mizan_jamiyya_groups;
  payment_row public.mizan_jamiyya_payments;
  member_start date;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.mizan_can_manage_jamiyya(p_group_id) then
    raise exception 'Not allowed to update payments' using errcode = '42501';
  end if;
  if p_cycle_month is null
     or p_cycle_month <> pg_catalog.date_trunc('month', p_cycle_month)::date then
    raise exception 'Invalid payment month' using errcode = '22023';
  end if;

  select * into group_row
  from public.mizan_jamiyya_groups g
  where g.id = p_group_id;
  if not found then
    raise exception 'Jamiyya group not found' using errcode = 'P0002';
  end if;
  if p_cycle_month < group_row.starts_on then
    raise exception 'Payment month cannot be before the group start month' using errcode = '22023';
  end if;

  select m.joined_on into member_start
  from public.mizan_jamiyya_members m
  where m.id = p_member_id
    and m.group_id = p_group_id;
  if not found then
    raise exception 'Jamiyya member not found' using errcode = 'P0002';
  end if;
  if p_cycle_month < member_start then
    raise exception 'Member has not joined in this payment month' using errcode = '22023';
  end if;

  insert into public.mizan_jamiyya_payments (
    group_id, member_id, cycle_month, amount, status, paid_at, recorded_by
  )
  values (
    p_group_id,
    p_member_id,
    p_cycle_month,
    group_row.monthly_contribution,
    case when p_paid then 'paid' else 'unpaid' end,
    case when p_paid then pg_catalog.now() else null end,
    current_user_id
  )
  on conflict on constraint mizan_jamiyya_payments_pkey do update
  set status = excluded.status,
      paid_at = excluded.paid_at,
      recorded_by = excluded.recorded_by,
      updated_at = pg_catalog.now()
  returning * into payment_row;

  return query
  select payment_row.group_id,
         payment_row.member_id,
         payment_row.cycle_month,
         payment_row.amount,
         payment_row.status,
         payment_row.paid_at;
end;
$$;

alter table public.mizan_jamiyya_groups enable row level security;
alter table public.mizan_jamiyya_members enable row level security;
alter table public.mizan_jamiyya_payments enable row level security;

revoke all on public.mizan_jamiyya_groups from public, anon, authenticated;
revoke all on public.mizan_jamiyya_members from public, anon, authenticated;
revoke all on public.mizan_jamiyya_payments from public, anon, authenticated;

grant select (
  id, title, monthly_contribution, starts_on, owner_name, stage, payout_amount,
  next_payment_date, completed_payments, total_payments, created_at
)
  on public.mizan_jamiyya_groups to authenticated;
grant select (id, group_id, display_name, is_owner, role, payout_month, joined_on, created_at)
  on public.mizan_jamiyya_members to authenticated;
grant insert (group_id, display_name, payout_month)
  on public.mizan_jamiyya_members to authenticated;
grant update (display_name, role, payout_month)
  on public.mizan_jamiyya_members to authenticated;
grant select (group_id, member_id, cycle_month, amount, status, paid_at, created_at, updated_at)
  on public.mizan_jamiyya_payments to authenticated;

drop policy if exists mizan_jamiyya_groups_select_access on public.mizan_jamiyya_groups;
create policy mizan_jamiyya_groups_select_access
  on public.mizan_jamiyya_groups for select to authenticated
  using (public.mizan_can_access_jamiyya(id));

drop policy if exists mizan_jamiyya_members_select_access on public.mizan_jamiyya_members;
create policy mizan_jamiyya_members_select_access
  on public.mizan_jamiyya_members for select to authenticated
  using (public.mizan_can_access_jamiyya(group_id));

drop policy if exists mizan_jamiyya_members_insert_managers on public.mizan_jamiyya_members;
create policy mizan_jamiyya_members_insert_managers
  on public.mizan_jamiyya_members for insert to authenticated
  with check (public.mizan_can_manage_jamiyya(group_id));

drop policy if exists mizan_jamiyya_members_update_managers on public.mizan_jamiyya_members;
create policy mizan_jamiyya_members_update_managers
  on public.mizan_jamiyya_members for update to authenticated
  using (public.mizan_can_manage_jamiyya(group_id))
  with check (public.mizan_can_manage_jamiyya(group_id));

drop policy if exists mizan_jamiyya_payments_select_access on public.mizan_jamiyya_payments;
create policy mizan_jamiyya_payments_select_access
  on public.mizan_jamiyya_payments for select to authenticated
  using (public.mizan_can_access_jamiyya(group_id));

revoke all on function public.mizan_can_access_jamiyya(uuid) from public, anon;
revoke all on function public.mizan_can_manage_jamiyya(uuid) from public, anon;
revoke all on function public.mizan_validate_jamiyya_member_month() from public, anon, authenticated;
revoke all on function public.mizan_create_jamiyya_group(text, numeric, date, integer, text, numeric, date, integer, integer) from public, anon;
revoke all on function public.mizan_set_jamiyya_payment(uuid, uuid, date, boolean) from public, anon;
grant execute on function public.mizan_can_access_jamiyya(uuid) to authenticated;
grant execute on function public.mizan_can_manage_jamiyya(uuid) to authenticated;
grant execute on function public.mizan_create_jamiyya_group(text, numeric, date, integer, text, numeric, date, integer, integer) to authenticated;
grant execute on function public.mizan_set_jamiyya_payment(uuid, uuid, date, boolean) to authenticated;

commit;
