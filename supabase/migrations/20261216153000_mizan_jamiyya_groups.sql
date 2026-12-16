-- Multi-member jamiyyas for Mizan.
-- Apply only to the Supabase project used by the Mizan app.
begin;

create table if not exists public.mizan_jamiyya_groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  owner_name text not null check (pg_catalog.length(pg_catalog.btrim(owner_name)) between 1 and 80),
  title text not null check (pg_catalog.length(pg_catalog.btrim(title)) between 2 and 80),
  monthly_contribution numeric(12, 3) not null check (monthly_contribution > 0),
  starts_on date not null check (starts_on = pg_catalog.date_trunc('month', starts_on)::date),
  created_at timestamptz not null default pg_catalog.now()
);

create table if not exists public.mizan_jamiyya_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.mizan_jamiyya_groups (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  invited_user_id uuid references auth.users (id) on delete set null,
  linked_account boolean generated always as (user_id is not null) stored,
  username text,
  display_name text not null check (pg_catalog.length(pg_catalog.btrim(display_name)) between 1 and 80),
  role text not null default 'member' check (role in ('organizer', 'member')),
  status text not null default 'active' check (status in ('active', 'invited')),
  payout_month date not null check (payout_month = pg_catalog.date_trunc('month', payout_month)::date),
  joined_on date not null default (
    pg_catalog.date_trunc('month', pg_catalog.now() at time zone 'Asia/Riyadh')::date
  ),
  created_at timestamptz not null default pg_catalog.now(),
  constraint mizan_jamiyya_members_link_state_valid check (
    (status = 'active' and invited_user_id is null) or
    (status = 'invited' and user_id is null and invited_user_id is not null)
  ),
  constraint mizan_jamiyya_members_id_group_unique unique (id, group_id)
);

create unique index if not exists mizan_jamiyya_members_user_unique
  on public.mizan_jamiyya_members (group_id, user_id)
  where user_id is not null;
create unique index if not exists mizan_jamiyya_members_pending_invitee_unique
  on public.mizan_jamiyya_members (group_id, invited_user_id)
  where invited_user_id is not null;
create unique index if not exists mizan_jamiyya_members_payout_month_unique
  on public.mizan_jamiyya_members (group_id, payout_month);

create table if not exists public.mizan_jamiyya_join_requests (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.mizan_jamiyya_groups (id) on delete cascade,
  member_id uuid references public.mizan_jamiyya_members (id) on delete set null,
  requested_by uuid not null references auth.users (id) on delete cascade,
  target_user_id uuid not null references auth.users (id) on delete cascade,
  group_title text not null,
  inviter_name text not null,
  target_username text not null,
  monthly_contribution numeric(12, 3) not null check (monthly_contribution > 0),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default pg_catalog.now(),
  decided_at timestamptz
);

create unique index if not exists mizan_jamiyya_join_requests_pending_unique
  on public.mizan_jamiyya_join_requests (group_id, target_user_id)
  where status = 'pending';

create table if not exists public.mizan_jamiyya_payments (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.mizan_jamiyya_groups (id) on delete cascade,
  member_id uuid not null,
  cycle_month date not null check (cycle_month = pg_catalog.date_trunc('month', cycle_month)::date),
  amount numeric(12, 3) not null check (amount > 0),
  status text not null default 'unpaid' check (status in ('paid', 'unpaid')),
  paid_at timestamptz,
  recorded_by uuid not null references auth.users (id),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint mizan_jamiyya_payments_member_group_fk
    foreign key (member_id, group_id)
    references public.mizan_jamiyya_members (id, group_id)
    on delete cascade,
  constraint mizan_jamiyya_payments_member_month_unique unique (member_id, cycle_month),
  constraint mizan_jamiyya_payments_paid_at_valid check (
    (status = 'paid' and paid_at is not null) or
    (status = 'unpaid' and paid_at is null)
  )
);

create index if not exists mizan_jamiyya_groups_owner_idx
  on public.mizan_jamiyya_groups (owner_id);
create index if not exists mizan_jamiyya_members_user_idx
  on public.mizan_jamiyya_members (user_id, group_id)
  where status = 'active';
create index if not exists mizan_jamiyya_requests_target_idx
  on public.mizan_jamiyya_join_requests (target_user_id, status, created_at desc);
create index if not exists mizan_jamiyya_payments_group_month_idx
  on public.mizan_jamiyya_payments (group_id, cycle_month);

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
  ) or exists (
    select 1
    from public.mizan_jamiyya_members m
    where m.group_id = p_group_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  );
$$;

create or replace function public.mizan_can_manage_jamiyya(p_group_id uuid)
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
  ) or exists (
    select 1
    from public.mizan_jamiyya_members m
    where m.group_id = p_group_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and m.role = 'organizer'
  );
$$;

create or replace function public.mizan_validate_jamiyya_member_month()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  group_start date;
  riyadh_month date := pg_catalog.date_trunc(
    'month',
    pg_catalog.now() at time zone 'Asia/Riyadh'
  )::date;
begin
  select g.starts_on into group_start
  from public.mizan_jamiyya_groups g
  where g.id = new.group_id;

  if group_start is null then
    raise exception 'Jamiyya group not found' using errcode = 'P0002';
  end if;
  if tg_op = 'INSERT' then
    if new.user_id is not null and exists (
      select 1
      from public.mizan_jamiyya_groups g
      where g.id = new.group_id
        and g.owner_id = new.user_id
        and new.role = 'organizer'
    ) then
      new.joined_on := group_start;
    else
      new.joined_on := greatest(group_start, riyadh_month);
    end if;
  elsif old.status = 'invited' and new.status = 'active' then
    new.joined_on := greatest(group_start, riyadh_month);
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
  p_starts_on date
)
returns table (
  id uuid,
  title text,
  monthly_contribution numeric,
  starts_on date,
  owner_name text,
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
     or p_starts_on <> pg_catalog.date_trunc('month', p_starts_on)::date then
    raise exception 'Invalid jamiyya group details' using errcode = '22023';
  end if;

  select p.username, p.display_name
    into owner_profile
  from public.profiles p
  where p.id = current_user_id;

  insert into public.mizan_jamiyya_groups (owner_id, owner_name, title, monthly_contribution, starts_on)
  values (
    current_user_id,
    coalesce(nullif(pg_catalog.btrim(owner_profile.display_name), ''), owner_profile.username, 'منظم الجمعية'),
    pg_catalog.btrim(p_title),
    p_monthly_contribution,
    p_starts_on
  )
  returning * into created_group;

  insert into public.mizan_jamiyya_members (
    group_id, user_id, username, display_name, role, status, payout_month, joined_on
  )
  values (
    created_group.id,
    current_user_id,
    owner_profile.username,
    coalesce(nullif(pg_catalog.btrim(owner_profile.display_name), ''), owner_profile.username, 'منظم الجمعية'),
    'organizer',
    'active',
    p_starts_on,
    p_starts_on
  );

  return query
  select created_group.id,
         created_group.title,
         created_group.monthly_contribution,
         created_group.starts_on,
         created_group.owner_name,
         created_group.created_at;
end;
$$;

create or replace function public.mizan_create_jamiyya_invitation(
  p_group_id uuid,
  p_username text,
  p_payout_month date
)
returns table (
  id uuid,
  group_id uuid,
  group_title text,
  inviter_name text,
  target_username text,
  monthly_contribution numeric,
  status text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  normalized_username text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));
  target_profile record;
  inviter_profile record;
  group_row public.mizan_jamiyya_groups;
  created_member public.mizan_jamiyya_members;
  created_request public.mizan_jamiyya_join_requests;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.mizan_can_manage_jamiyya(p_group_id) then
    raise exception 'Not allowed to invite members' using errcode = '42501';
  end if;
  if normalized_username !~ '^[a-z0-9][a-z0-9._-]{2,23}$'
     or p_payout_month is null
     or p_payout_month <> pg_catalog.date_trunc('month', p_payout_month)::date then
    raise exception 'Invalid invite details' using errcode = '22023';
  end if;

  select p.id, p.username
    into target_profile
  from public.profiles p
  where pg_catalog.lower(p.username) = normalized_username
  limit 1;
  if target_profile.id is null then
    raise exception 'Mizan username not found' using errcode = 'P0002';
  end if;
  if target_profile.id = current_user_id then
    raise exception 'Cannot invite yourself' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.mizan_jamiyya_members m
    where m.group_id = p_group_id
      and m.user_id = target_profile.id
      and m.status = 'active'
  ) then
    raise exception 'User is already a member' using errcode = '23505';
  end if;

  select * into group_row
  from public.mizan_jamiyya_groups g
  where g.id = p_group_id;
  select p.username, p.display_name
    into inviter_profile
  from public.profiles p
  where p.id = current_user_id;

  insert into public.mizan_jamiyya_members (
    group_id, invited_user_id, username, display_name, role, status, payout_month
  )
  values (
    p_group_id,
    target_profile.id,
    target_profile.username,
    target_profile.username,
    'member',
    'invited',
    p_payout_month
  )
  returning * into created_member;

  insert into public.mizan_jamiyya_join_requests (
    group_id,
    member_id,
    requested_by,
    target_user_id,
    group_title,
    inviter_name,
    target_username,
    monthly_contribution
  )
  values (
    p_group_id,
    created_member.id,
    current_user_id,
    target_profile.id,
    group_row.title,
    coalesce(nullif(pg_catalog.btrim(inviter_profile.display_name), ''), inviter_profile.username, 'عضو ميزان'),
    target_profile.username,
    group_row.monthly_contribution
  )
  returning * into created_request;

  return query
  select created_request.id,
         created_request.group_id,
         created_request.group_title,
         created_request.inviter_name,
         created_request.target_username,
         created_request.monthly_contribution,
         created_request.status,
         created_request.created_at;
end;
$$;

create or replace function public.mizan_respond_jamiyya_invitation(
  p_request_id uuid,
  p_accept boolean
)
returns table (
  id uuid,
  group_id uuid,
  group_title text,
  inviter_name text,
  target_username text,
  monthly_contribution numeric,
  status text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  request_row public.mizan_jamiyya_join_requests;
  member_profile record;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  select * into request_row
  from public.mizan_jamiyya_join_requests r
  where r.id = p_request_id
    and r.target_user_id = current_user_id
  for update;
  if not found then
    raise exception 'Invitation not found' using errcode = 'P0002';
  end if;
  if request_row.status <> 'pending' then
    raise exception 'Invitation is no longer pending' using errcode = '22023';
  end if;

  if p_accept then
    select p.username, p.display_name
      into member_profile
    from public.profiles p
    where p.id = current_user_id;

    update public.mizan_jamiyya_members m
    set user_id = current_user_id,
        invited_user_id = null,
        username = member_profile.username,
        display_name = coalesce(nullif(pg_catalog.btrim(member_profile.display_name), ''), member_profile.username),
        status = 'active'
    where m.id = request_row.member_id
      and m.group_id = request_row.group_id
      and m.invited_user_id = current_user_id
      and m.status = 'invited';
    if not found then
      raise exception 'Invitation member record not found' using errcode = 'P0002';
    end if;

    update public.mizan_jamiyya_join_requests r
    set status = 'accepted', decided_at = pg_catalog.now()
    where r.id = request_row.id
    returning * into request_row;
  else
    delete from public.mizan_jamiyya_members m
    where m.id = request_row.member_id
      and m.group_id = request_row.group_id
      and m.invited_user_id = current_user_id
      and m.status = 'invited';

    update public.mizan_jamiyya_join_requests r
    set status = 'declined', member_id = null, decided_at = pg_catalog.now()
    where r.id = request_row.id
    returning * into request_row;
  end if;

  return query
  select request_row.id,
         request_row.group_id,
         request_row.group_title,
         request_row.inviter_name,
         request_row.target_username,
         request_row.monthly_contribution,
         request_row.status,
         request_row.created_at;
end;
$$;

create or replace function public.mizan_get_jamiyya_invitations()
returns table (
  id uuid,
  group_id uuid,
  group_title text,
  inviter_name text,
  target_username text,
  monthly_contribution numeric,
  status text,
  created_at timestamptz,
  direction text
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id,
         r.group_id,
         r.group_title,
         r.inviter_name,
         r.target_username,
         r.monthly_contribution,
         r.status,
         r.created_at,
         case when r.target_user_id = (select auth.uid()) then 'incoming' else 'outgoing' end
  from public.mizan_jamiyya_join_requests r
  where (select auth.uid()) is not null
    and (
      r.target_user_id = (select auth.uid())
      or r.requested_by = (select auth.uid())
      or public.mizan_can_manage_jamiyya(r.group_id)
    )
  order by r.created_at desc;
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
  if not exists (
    select 1
    from public.mizan_jamiyya_members m
    where m.id = p_member_id
      and m.group_id = p_group_id
      and m.status = 'active'
  ) then
    raise exception 'Jamiyya member not found' using errcode = 'P0002';
  end if;
  if exists (
    select 1
    from public.mizan_jamiyya_members m
    where m.id = p_member_id
      and m.group_id = p_group_id
      and m.joined_on > p_cycle_month
  ) then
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
  on conflict (member_id, cycle_month) do update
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
alter table public.mizan_jamiyya_join_requests enable row level security;
alter table public.mizan_jamiyya_payments enable row level security;

revoke all on public.mizan_jamiyya_groups from public, anon, authenticated;
revoke all on public.mizan_jamiyya_members from public, anon, authenticated;
revoke all on public.mizan_jamiyya_join_requests from public, anon, authenticated;
revoke all on public.mizan_jamiyya_payments from public, anon, authenticated;

grant select (id, title, monthly_contribution, starts_on, owner_name, created_at)
  on public.mizan_jamiyya_groups to authenticated;
grant select (id, group_id, linked_account, display_name, role, status, payout_month, joined_on, created_at)
  on public.mizan_jamiyya_members to authenticated;
grant insert (group_id, display_name, payout_month) on public.mizan_jamiyya_members to authenticated;
grant update (display_name, role, payout_month) on public.mizan_jamiyya_members to authenticated;
grant select (
  group_id, member_id, cycle_month, amount, status, paid_at, created_at, updated_at
) on public.mizan_jamiyya_payments to authenticated;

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
revoke all on function public.mizan_create_jamiyya_group(text, numeric, date) from public, anon;
revoke all on function public.mizan_create_jamiyya_invitation(uuid, text, date) from public, anon;
revoke all on function public.mizan_respond_jamiyya_invitation(uuid, boolean) from public, anon;
revoke all on function public.mizan_get_jamiyya_invitations() from public, anon;
revoke all on function public.mizan_set_jamiyya_payment(uuid, uuid, date, boolean) from public, anon;
grant execute on function public.mizan_can_access_jamiyya(uuid) to authenticated;
grant execute on function public.mizan_can_manage_jamiyya(uuid) to authenticated;
grant execute on function public.mizan_create_jamiyya_group(text, numeric, date) to authenticated;
grant execute on function public.mizan_create_jamiyya_invitation(uuid, text, date) to authenticated;
grant execute on function public.mizan_respond_jamiyya_invitation(uuid, boolean) to authenticated;
grant execute on function public.mizan_get_jamiyya_invitations() to authenticated;
grant execute on function public.mizan_set_jamiyya_payment(uuid, uuid, date, boolean) to authenticated;

commit;
