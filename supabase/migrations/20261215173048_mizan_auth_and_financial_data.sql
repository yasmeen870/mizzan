create table public.mizan_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique,
  salary numeric(12, 3) check (salary is null or salary >= 0),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint mizan_profiles_username_format
    check (username ~ '^[a-z0-9][a-z0-9._-]{2,23}$')
);

create table public.mizan_commitments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (pg_catalog.length(pg_catalog.btrim(name)) between 1 and 80),
  kind text not null check (kind in ('subscription', 'jamiyya', 'installment')),
  amount numeric(12, 3) not null check (amount >= 0),
  due_date date not null,
  frequency text not null default 'monthly'
    check (frequency in ('monthly', 'one-time')),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint mizan_commitments_id_user_unique unique (id, user_id)
);

create table public.mizan_expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  commitment_id uuid,
  name text not null check (pg_catalog.length(pg_catalog.btrim(name)) between 1 and 80),
  amount numeric(12, 3) not null check (amount >= 0),
  spent_at date not null default current_date,
  category text,
  created_at timestamptz not null default pg_catalog.now(),
  constraint mizan_expenses_commitment_belongs_to_user
    foreign key (commitment_id, user_id)
    references public.mizan_commitments (id, user_id)
    on delete set null (commitment_id)
);

create table public.mizan_jamiyyah (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  title text not null check (pg_catalog.length(pg_catalog.btrim(title)) between 1 and 80),
  phase_label text not null default 'المرحلة الأولى',
  turn_number integer not null check (turn_number > 0),
  payout_amount numeric(12, 3) not null check (payout_amount >= 0),
  contribution_amount numeric(12, 3) not null check (contribution_amount >= 0),
  starts_on date not null default (date_trunc('month', current_date)::date),
  next_payment_date date not null,
  completed_payments integer not null default 0 check (completed_payments >= 0),
  total_payments integer not null check (total_payments > 0),
  member_names text[] not null default '{}'::text[],
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint mizan_jamiyyah_progress_valid
    check (completed_payments <= total_payments and turn_number <= total_payments),
  constraint mizan_jamiyyah_member_names_limit
    check (cardinality(member_names) <= 100)
);

create table public.mizan_auth_rate_limits (
  action text not null check (action in ('login', 'register')),
  ip_hash text not null,
  window_started_at timestamptz not null default pg_catalog.now(),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  primary key (action, ip_hash)
);

alter table public.mizan_profiles enable row level security;
alter table public.mizan_commitments enable row level security;
alter table public.mizan_expenses enable row level security;
alter table public.mizan_jamiyyah enable row level security;
alter table public.mizan_auth_rate_limits enable row level security;

revoke all on public.mizan_profiles from public, anon, authenticated;
revoke all on public.mizan_commitments from public, anon, authenticated;
revoke all on public.mizan_expenses from public, anon, authenticated;
revoke all on public.mizan_jamiyyah from public, anon, authenticated;
revoke all on public.mizan_auth_rate_limits from public, anon, authenticated;

grant select, insert, update on public.mizan_profiles to authenticated;
grant select, insert, update, delete on public.mizan_commitments to authenticated;
grant select, insert, update, delete on public.mizan_expenses to authenticated;
grant select, insert, update, delete on public.mizan_jamiyyah to authenticated;
grant select, insert, update, delete on public.mizan_auth_rate_limits to service_role;

create policy mizan_profiles_select_own
  on public.mizan_profiles for select to authenticated
  using ((select auth.uid()) = user_id);

create policy mizan_profiles_insert_own
  on public.mizan_profiles for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy mizan_profiles_update_own
  on public.mizan_profiles for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy mizan_commitments_owner_access
  on public.mizan_commitments for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy mizan_expenses_owner_access
  on public.mizan_expenses for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy mizan_jamiyyah_owner_access
  on public.mizan_jamiyyah for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create or replace function public.mizan_consume_auth_attempt(
  p_action text,
  p_ip_hash text,
  p_max_attempts integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_attempts integer;
begin
  if p_action not in ('login', 'register')
     or p_max_attempts < 1
     or p_window_seconds < 1
     or pg_catalog.length(p_ip_hash) <> 64 then
    raise exception 'Invalid rate limit request';
  end if;

  insert into public.mizan_auth_rate_limits (
    action,
    ip_hash,
    window_started_at,
    attempt_count
  )
  values (p_action, p_ip_hash, pg_catalog.now(), 1)
  on conflict (action, ip_hash) do update
    set window_started_at = case
          when public.mizan_auth_rate_limits.window_started_at
                 + (p_window_seconds * interval '1 second') <= pg_catalog.now()
            then pg_catalog.now()
          else public.mizan_auth_rate_limits.window_started_at
        end,
        attempt_count = case
          when public.mizan_auth_rate_limits.window_started_at
                 + (p_window_seconds * interval '1 second') <= pg_catalog.now()
            then 1
          else public.mizan_auth_rate_limits.attempt_count + 1
        end
  returning attempt_count into current_attempts;

  return current_attempts <= p_max_attempts;
end;
$$;

revoke all on function public.mizan_consume_auth_attempt(text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.mizan_consume_auth_attempt(text, text, integer, integer)
  to service_role;

create or replace function public.mizan_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

revoke all on function public.mizan_set_updated_at() from public, anon, authenticated;

create trigger mizan_profiles_set_updated_at
  before update on public.mizan_profiles
  for each row execute function public.mizan_set_updated_at();

create trigger mizan_commitments_set_updated_at
  before update on public.mizan_commitments
  for each row execute function public.mizan_set_updated_at();

create trigger mizan_jamiyyah_set_updated_at
  before update on public.mizan_jamiyyah
  for each row execute function public.mizan_set_updated_at();

create or replace function public.mizan_handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_username text;
begin
  normalized_username := pg_catalog.lower(
    pg_catalog.btrim(coalesce(new.raw_user_meta_data ->> 'username', ''))
  );

  if normalized_username = '' then
    normalized_username := 'user_' || pg_catalog.left(
      pg_catalog.replace(new.id::text, '-', ''),
      12
    );
  end if;

  insert into public.mizan_profiles (user_id, username)
  values (new.id, normalized_username)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

revoke all on function public.mizan_handle_new_auth_user()
  from public, anon, authenticated;

create trigger mizan_on_auth_user_created
  after insert on auth.users
  for each row execute function public.mizan_handle_new_auth_user();
