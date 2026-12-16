-- Mizan Supabase schema setup and safe upgrade.
-- Run manually in the SQL Editor of Mizan's Supabase project.
-- This script preserves existing rows. Legacy mizan_commitments and
-- mizan_expenses rows are copied into the current table names, not deleted.
-- The explicit transaction applies all schema changes and legacy copies
-- atomically. If any preflight, migration, or constraint fails, nothing commits.
begin;

-- 1. Profiles. Existing public.profiles rows are preserved.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique,
  display_name text,
  email text,
  salary numeric(12, 3) not null default 0 check (salary >= 0),
  salary_day integer check (salary_day is null or salary_day between 1 and 31),
  created_at timestamptz not null default pg_catalog.now()
);

alter table public.profiles
  add column if not exists display_name text,
  add column if not exists email text,
  add column if not exists salary_day integer;

alter table public.profiles
  alter column salary set default 0;

alter table public.profiles
  drop constraint if exists profiles_salary_day_check;
alter table public.profiles
  add constraint profiles_salary_day_check
  check (salary_day is null or salary_day between 1 and 31);

-- Do not silently rename existing users if case-insensitive duplicates exist.
-- Resolve any reported duplicates manually, then rerun this setup.
do $$
declare
  duplicate_usernames text;
begin
  select pg_catalog.string_agg(
    duplicates.normalized_username,
    ', ' order by duplicates.normalized_username
  )
    into duplicate_usernames
  from (
    select lower(username) as normalized_username
    from public.profiles
    where username is not null
    group by lower(username)
    having count(*) > 1
  ) duplicates;

  if duplicate_usernames is not null then
    raise exception
      'Cannot create case-insensitive username uniqueness. Resolve these duplicate usernames first: %',
      duplicate_usernames;
  end if;
end;
$$;

create unique index if not exists profiles_username_case_insensitive_unique
  on public.profiles (lower(username));

alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select, insert, update on public.profiles to authenticated;

drop policy if exists profiles_select_own on public.profiles;
drop policy if exists "read own profile" on public.profiles;
create policy profiles_select_own
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists profiles_insert_own on public.profiles;
drop policy if exists "insert own profile" on public.profiles;
create policy profiles_insert_own
  on public.profiles for insert to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists profiles_update_own on public.profiles;
drop policy if exists "update own profile" on public.profiles;
create policy profiles_update_own
  on public.profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  raw_name text;
  normalized_username text;
begin
  raw_name := coalesce(new.raw_user_meta_data ->> 'username', '');
  if pg_catalog.btrim(raw_name) = '' and coalesce(new.email, '') ilike '%@mizan.app' then
    raw_name := pg_catalog.split_part(new.email, '@', 1);
  end if;

  normalized_username := pg_catalog.regexp_replace(
    pg_catalog.lower(pg_catalog.btrim(raw_name)),
    '[^a-z0-9._-]',
    '',
    'g'
  );

  if normalized_username !~ '^[a-z0-9][a-z0-9._-]{2,23}$' then
    normalized_username := 'user_' || pg_catalog.left(
      pg_catalog.replace(new.id::text, '-', ''),
      12
    );
  end if;

  if exists (
    select 1
    from public.profiles p
    where lower(p.username) = lower(normalized_username)
      and p.id <> new.id
  ) then
    raise exception using
      errcode = '23505',
      message = 'Username already exists',
      constraint = 'profiles_username_case_insensitive_unique';
  end if;

  insert into public.profiles (id, username, salary)
  values (new.id, normalized_username, 0)
  on conflict (id) do nothing;

  return new;
end;
$$;

revoke all on function public.handle_new_user()
  from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 2. Commitments. One row represents a recurring obligation or installment plan.
create table if not exists public.commitments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (pg_catalog.length(pg_catalog.btrim(name)) between 1 and 80),
  kind text not null default 'installment'
    check (kind in ('subscription', 'jamiyya', 'installment')),
  amount numeric(12, 3) not null check (amount >= 0),
  due_date date not null,
  frequency text not null default 'monthly'
    check (frequency in ('monthly', 'one-time')),
  remaining_installments integer
    check (remaining_installments is null or remaining_installments >= 0),
  category text,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

-- Add newer optional fields when upgrading a table created by an earlier setup.
alter table public.commitments
  add column if not exists remaining_installments integer,
  add column if not exists category text,
  add column if not exists updated_at timestamptz not null default pg_catalog.now();

create unique index if not exists commitments_id_user_unique
  on public.commitments (id, user_id);

-- 3. Expenses. A commitment/payment link is optional. Linked expenses are
-- connected to one payment cycle below so the app can identify the same money.
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  commitment_id uuid,
  name text not null check (pg_catalog.length(pg_catalog.btrim(name)) between 1 and 80),
  amount numeric(12, 3) not null check (amount >= 0),
  spent_at date not null default current_date,
  category text,
  created_at timestamptz not null default pg_catalog.now()
);

alter table public.expenses
  add column if not exists commitment_id uuid,
  add column if not exists category text;

create unique index if not exists expenses_id_user_unique
  on public.expenses (id, user_id);

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.expenses'::regclass
      and conname = 'expenses_commitment_belongs_to_user'
  ) then
    alter table public.expenses
      add constraint expenses_commitment_belongs_to_user
      foreign key (commitment_id, user_id)
      references public.commitments (id, user_id)
      on delete set null (commitment_id);
  end if;
end;
$$;

-- 4. Payments. The unique commitment/date pair makes a payment cycle
-- idempotent. An expense may be linked to at most one payment, and vice versa.
create table if not exists public.commitment_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  commitment_id uuid not null,
  due_date date not null,
  amount numeric(12, 3) not null check (amount >= 0),
  status text not null default 'unpaid' check (status in ('unpaid', 'paid')),
  paid_at timestamptz,
  expense_id uuid,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

alter table public.commitment_payments
  add column if not exists expense_id uuid,
  add column if not exists paid_at timestamptz,
  add column if not exists updated_at timestamptz not null default pg_catalog.now();

create unique index if not exists commitment_payments_id_user_unique
  on public.commitment_payments (id, user_id);
create unique index if not exists commitment_payments_commitment_cycle_unique
  on public.commitment_payments (commitment_id, due_date);
create unique index if not exists commitment_payments_expense_unique
  on public.commitment_payments (expense_id)
  where expense_id is not null;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.commitment_payments'::regclass
      and conname = 'commitment_payments_commitment_belongs_to_user'
  ) then
    alter table public.commitment_payments
      add constraint commitment_payments_commitment_belongs_to_user
      foreign key (commitment_id, user_id)
      references public.commitments (id, user_id)
      on delete cascade;
  end if;

  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.commitment_payments'::regclass
      and conname = 'commitment_payments_expense_belongs_to_user'
  ) then
    alter table public.commitment_payments
      add constraint commitment_payments_expense_belongs_to_user
      foreign key (expense_id, user_id)
      references public.expenses (id, user_id)
      on delete set null (expense_id);
  end if;
end;
$$;

alter table public.expenses
  add column if not exists commitment_payment_id uuid;

create unique index if not exists expenses_commitment_payment_unique
  on public.expenses (commitment_payment_id)
  where commitment_payment_id is not null;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.expenses'::regclass
      and conname = 'expenses_payment_belongs_to_user'
  ) then
    alter table public.expenses
      add constraint expenses_payment_belongs_to_user
      foreign key (commitment_payment_id, user_id)
      references public.commitment_payments (id, user_id)
      on delete set null (commitment_payment_id);
  end if;
end;
$$;

-- A payment and its linked expense must belong to the same user and commitment.
-- If the expense has no commitment link yet, fill it from the payment.
create or replace function public.validate_commitment_payment()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  linked_commitment_id uuid;
begin
  if new.status = 'paid' then
    new.paid_at := coalesce(new.paid_at, pg_catalog.now());
  else
    new.paid_at := null;
    if new.expense_id is not null then
      raise exception 'A payment linked to an expense cannot be marked unpaid. Unlink or remove the expense first.';
    end if;
  end if;

  if new.expense_id is not null then
    select e.commitment_id
      into linked_commitment_id
    from public.expenses e
    where e.id = new.expense_id
      and e.user_id = new.user_id
    for update;

    if not found then
      raise exception 'The linked expense does not belong to this user.';
    end if;

    if linked_commitment_id is not null
      and linked_commitment_id <> new.commitment_id then
      raise exception 'The linked expense belongs to a different commitment.';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.sync_commitment_payment_expense()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
    and old.expense_id is not null
    and old.expense_id is distinct from new.expense_id then
    update public.expenses
      set commitment_payment_id = null
    where id = old.expense_id
      and user_id = old.user_id
      and commitment_payment_id = old.id;
  end if;

  if new.expense_id is not null then
    update public.expenses
      set commitment_id = new.commitment_id,
          commitment_payment_id = new.id
    where id = new.expense_id
      and user_id = new.user_id;
  end if;

  return new;
end;
$$;

create or replace function public.protect_linked_commitment_payment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and old.expense_id is not null
    and pg_catalog.pg_trigger_depth() = 1 then
    raise exception
      'Unlink or delete the associated expense before deleting this payment';
  end if;

  if tg_op = 'UPDATE'
    and old.expense_id is not null
    and new.expense_id is distinct from old.expense_id
    and exists (
      select 1
      from public.expenses e
      where e.id = old.expense_id
        and e.user_id = old.user_id
    ) then
    raise exception
      'A payment cannot be unlinked or relinked while its expense exists; delete the expense first';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create or replace function public.validate_expense_payment_link()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  payment_commitment_id uuid;
  payment_expense_id uuid;
begin
  if new.commitment_payment_id is not null then
    select p.commitment_id, p.expense_id
      into payment_commitment_id, payment_expense_id
    from public.commitment_payments p
    where p.id = new.commitment_payment_id
      and p.user_id = new.user_id;

    if not found
      or payment_expense_id is distinct from new.id
      or payment_commitment_id is distinct from new.commitment_id then
      raise exception 'The expense and payment links must refer to the same user, payment, and commitment.';
    end if;
  end if;

  if tg_op = 'UPDATE'
    and new.commitment_id is distinct from old.commitment_id
    and exists (
      select 1
      from public.commitment_payments p
      where p.expense_id = new.id
        and p.commitment_id is distinct from new.commitment_id
    ) then
    raise exception 'Update the linked payment commitment before changing this expense commitment.';
  end if;

  return new;
end;
$$;

drop trigger if exists commitment_payments_validate on public.commitment_payments;
create trigger commitment_payments_validate
  before insert or update on public.commitment_payments
  for each row execute function public.validate_commitment_payment();

drop trigger if exists commitment_payments_sync_expense on public.commitment_payments;
create trigger commitment_payments_sync_expense
  after insert or update on public.commitment_payments
  for each row execute function public.sync_commitment_payment_expense();

drop trigger if exists commitment_payments_protect_linked_delete on public.commitment_payments;
create trigger commitment_payments_protect_linked_delete
  before update or delete on public.commitment_payments
  for each row execute function public.protect_linked_commitment_payment();

drop trigger if exists expenses_validate_payment_link on public.expenses;
create trigger expenses_validate_payment_link
  before insert or update on public.expenses
  for each row execute function public.validate_expense_payment_link();

-- Record an expense against a commitment and mark its scheduled payment paid
-- in one database transaction. If either write or either trigger fails, both
-- writes roll back together.
create or replace function public.record_commitment_expense(
  p_expense_id uuid,
  p_user_id uuid,
  p_commitment_id uuid,
  p_name text,
  p_amount numeric,
  p_spent_at date,
  p_category text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  commitment_due_date date;
  payment_id uuid;
begin
  if (select auth.uid()) is distinct from p_user_id then
    raise exception using
      errcode = '42501',
      message = 'You can only record expenses for your own account';
  end if;

  select c.due_date
    into commitment_due_date
  from public.commitments c
  where c.id = p_commitment_id
    and c.user_id = p_user_id
  for update;

  if not found then
    raise exception using
      errcode = '23503',
      message = 'The commitment does not exist or does not belong to this user';
  end if;

  insert into public.expenses (
    id, user_id, commitment_id, name, amount, spent_at, category
  )
  values (
    p_expense_id,
    p_user_id,
    p_commitment_id,
    pg_catalog.btrim(p_name),
    p_amount,
    p_spent_at,
    p_category
  );

  insert into public.commitment_payments as existing (
    user_id, commitment_id, due_date, amount, status, paid_at, expense_id
  )
  values (
    p_user_id,
    p_commitment_id,
    commitment_due_date,
    p_amount,
    'paid',
    pg_catalog.now(),
    p_expense_id
  )
  on conflict (commitment_id, due_date)
  do update set
    amount = excluded.amount,
    status = 'paid',
    paid_at = pg_catalog.now(),
    expense_id = excluded.expense_id
  where existing.user_id = excluded.user_id
    and (
      existing.expense_id is null
      or existing.expense_id = excluded.expense_id
    )
  returning id into payment_id;

  if payment_id is null then
    raise exception using
      errcode = '23505',
      message = 'This payment cycle already has a different linked expense';
  end if;

  return p_expense_id;
end;
$$;

-- 5. Migrate existing legacy app tables without deleting or changing their rows.
-- The old names were mizan_commitments and mizan_expenses; current app queries
-- commitments and expenses. Conflicting IDs already present in the new tables
-- are left untouched.
do $$
declare
  expected record;
  missing_or_wrong text;
begin
  if pg_catalog.to_regclass('public.mizan_commitments') is not null then
    select pg_catalog.string_agg(
      expected.column_name || ' expected ' || expected.data_type,
      ', '
    )
      into missing_or_wrong
    from (
      values
        ('id', 'uuid'),
        ('user_id', 'uuid'),
        ('name', 'text'),
        ('kind', 'text'),
        ('amount', 'numeric'),
        ('due_date', 'date'),
        ('frequency', 'text')
    ) as expected(column_name, data_type)
    where not exists (
      select 1
      from information_schema.columns actual
      where actual.table_schema = 'public'
        and actual.table_name = 'mizan_commitments'
        and actual.column_name = expected.column_name
        and actual.data_type = expected.data_type
    );

    if missing_or_wrong is not null then
      raise exception
        'Legacy public.mizan_commitments has missing or incompatible columns: %',
        missing_or_wrong;
    end if;

    execute $migrate$
      insert into public.commitments
        (id, user_id, name, kind, amount, due_date, frequency)
      select
        id, user_id, name, kind, amount, due_date, frequency
      from public.mizan_commitments
      on conflict (id) do nothing
    $migrate$;
  end if;

  if pg_catalog.to_regclass('public.mizan_expenses') is not null then
    select pg_catalog.string_agg(
      expected.column_name || ' expected ' || expected.data_type,
      ', '
    )
      into missing_or_wrong
    from (
      values
        ('id', 'uuid'),
        ('user_id', 'uuid'),
        ('commitment_id', 'uuid'),
        ('name', 'text'),
        ('amount', 'numeric'),
        ('spent_at', 'date'),
        ('category', 'text')
    ) as expected(column_name, data_type)
    where not exists (
      select 1
      from information_schema.columns actual
      where actual.table_schema = 'public'
        and actual.table_name = 'mizan_expenses'
        and actual.column_name = expected.column_name
        and actual.data_type = expected.data_type
    );

    if missing_or_wrong is not null then
      raise exception
        'Legacy public.mizan_expenses has missing or incompatible columns: %',
        missing_or_wrong;
    end if;

    if exists (
      select 1
      from public.mizan_expenses old
      where old.commitment_id is not null
      group by old.commitment_id, old.spent_at
      having count(*) > 1
    ) then
      raise exception
        'Legacy mizan_expenses has multiple expenses for the same commitment and date; reconcile those rows before migrating payment links';
    end if;

    execute $migrate$
      insert into public.expenses
        (id, user_id, commitment_id, name, amount, spent_at, category)
      select
        old.id,
        old.user_id,
        case
          when old.commitment_id is not null and exists (
            select 1
            from public.commitments c
            where c.id = old.commitment_id
              and c.user_id = old.user_id
          ) then old.commitment_id
          else null
        end,
        old.name,
        old.amount,
        old.spent_at,
        old.category
      from public.mizan_expenses old
      on conflict (id) do nothing
    $migrate$;

    -- In the legacy app, commitment_id marked an expense as a paid installment.
    -- Recreate that paid-payment link so the dashboard still deduplicates it.
    execute $migrate$
      insert into public.commitment_payments as existing
        (user_id, commitment_id, due_date, amount, status, paid_at, expense_id)
      select
        old.user_id,
        old.commitment_id,
        old.spent_at,
        old.amount,
        'paid',
        pg_catalog.now(),
        old.id
      from public.mizan_expenses old
      join public.commitments c
        on c.id = old.commitment_id
       and c.user_id = old.user_id
      on conflict (commitment_id, due_date)
      do update set
        amount = excluded.amount,
        status = 'paid',
        paid_at = coalesce(
          existing.paid_at,
          excluded.paid_at
        ),
        expense_id = coalesce(
          existing.expense_id,
          excluded.expense_id
        )
      where existing.user_id = excluded.user_id
        and (
          existing.expense_id is null
          or existing.expense_id = excluded.expense_id
        )
    $migrate$;

    if exists (
      select 1
      from public.mizan_expenses old
      join public.commitments c
        on c.id = old.commitment_id
       and c.user_id = old.user_id
      where not exists (
        select 1
        from public.commitment_payments p
        where p.commitment_id = old.commitment_id
          and p.due_date = old.spent_at
          and p.user_id = old.user_id
          and p.expense_id = old.id
      )
    ) then
      raise exception
        'A legacy linked expense conflicts with an existing payment link; no migration changes were committed';
    end if;
  end if;
end;
$$;

-- 6. Jamiyya summary. Keep the existing table and its user-owned row intact.
create table if not exists public.mizan_jamiyyah (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  title text not null check (pg_catalog.length(pg_catalog.btrim(title)) between 1 and 80),
  phase_label text not null default 'المرحلة الأولى',
  turn_number integer not null check (turn_number > 0),
  payout_amount numeric(12, 3) not null check (payout_amount >= 0),
  contribution_amount numeric(12, 3) not null check (contribution_amount >= 0),
  starts_on date not null default (pg_catalog.date_trunc('month', current_date)::date),
  next_payment_date date not null,
  completed_payments integer not null default 0 check (completed_payments >= 0),
  total_payments integer not null check (total_payments > 0),
  member_names text[] not null default '{}'::text[],
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint mizan_jamiyyah_progress_valid
    check (completed_payments <= total_payments and turn_number <= total_payments),
  constraint mizan_jamiyyah_member_names_limit
    check (pg_catalog.cardinality(member_names) <= 100)
);

-- Maintain updated_at on editable records.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists commitments_set_updated_at on public.commitments;
create trigger commitments_set_updated_at
  before update on public.commitments
  for each row execute function public.set_updated_at();

drop trigger if exists commitment_payments_set_updated_at on public.commitment_payments;
create trigger commitment_payments_set_updated_at
  before update on public.commitment_payments
  for each row execute function public.set_updated_at();

drop trigger if exists mizan_jamiyyah_set_updated_at on public.mizan_jamiyyah;
create trigger mizan_jamiyyah_set_updated_at
  before update on public.mizan_jamiyyah
  for each row execute function public.set_updated_at();

-- 7. Row-level security and grants. Each authenticated user can access only
-- their own records; foreign keys prevent cross-user links.
alter table public.commitments enable row level security;
alter table public.expenses enable row level security;
alter table public.commitment_payments enable row level security;
alter table public.mizan_jamiyyah enable row level security;

revoke all on public.commitments from public, anon, authenticated;
revoke all on public.expenses from public, anon, authenticated;
revoke all on public.commitment_payments from public, anon, authenticated;
revoke all on public.mizan_jamiyyah from public, anon, authenticated;

grant select, insert, update, delete on public.commitments to authenticated;
grant select, insert, update, delete on public.expenses to authenticated;
grant select, insert, update, delete on public.commitment_payments to authenticated;
grant select, insert, update, delete on public.mizan_jamiyyah to authenticated;

drop policy if exists commitments_owner_access on public.commitments;
create policy commitments_owner_access
  on public.commitments for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists expenses_owner_access on public.expenses;
create policy expenses_owner_access
  on public.expenses for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists commitment_payments_owner_access on public.commitment_payments;
create policy commitment_payments_owner_access
  on public.commitment_payments for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists mizan_jamiyyah_owner_access on public.mizan_jamiyyah;
create policy mizan_jamiyyah_owner_access
  on public.mizan_jamiyyah for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Trigger functions are only used by database triggers.
revoke all on function public.validate_commitment_payment()
  from public, anon, authenticated;
revoke all on function public.sync_commitment_payment_expense()
  from public, anon, authenticated;
revoke all on function public.protect_linked_commitment_payment()
  from public, anon, authenticated;
revoke all on function public.validate_expense_payment_link()
  from public, anon, authenticated;
revoke all on function public.set_updated_at()
  from public, anon, authenticated;

-- Keep the existing database event trigger working as postgres, but do not
-- expose its SECURITY DEFINER function through the public API roles.
do $$
begin
  if pg_catalog.to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke all on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end;
$$;

revoke all on function public.record_commitment_expense(
  uuid, uuid, uuid, text, numeric, date, text
) from public, anon, authenticated;
grant execute on function public.record_commitment_expense(
  uuid, uuid, uuid, text, numeric, date, text
) to authenticated;

commit;
