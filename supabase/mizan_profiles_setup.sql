-- إعداد قاعدة بيانات تطبيق ميزان في Supabase
-- شغّل هذا الملف بالكامل في Supabase SQL Editor داخل مشروع ميزان.

-- 1. جدول الملفات الشخصية (profiles)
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
  drop constraint if exists profiles_salary_day_check;
alter table public.profiles
  add constraint profiles_salary_day_check
  check (salary_day is null or salary_day between 1 and 31);

alter table public.profiles
  alter column salary set default 0;

alter table public.profiles enable row level security;

revoke all on public.profiles from public, anon, authenticated;
grant select, insert, update on public.profiles to authenticated;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own
  on public.profiles for insert to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists profiles_update_own on public.profiles;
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

-- 2. جدول الالتزامات المتكررة والأقساط (commitments)
create table if not exists public.commitments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (pg_catalog.length(pg_catalog.btrim(name)) between 1 and 80),
  kind text not null default 'installment' check (kind in ('subscription', 'jamiyya', 'installment')),
  amount numeric(12, 3) not null check (amount >= 0),
  due_date date not null,
  frequency text not null default 'monthly' check (frequency in ('monthly', 'one-time')),
  remaining_installments integer check (remaining_installments is null or remaining_installments >= 0),
  category text,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint commitments_id_user_unique unique (id, user_id)
);

-- 3. جدول المصاريف الفعلية (expenses) مع ربط اختياري بالالتزام لمنع التكرار
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  commitment_id uuid,
  name text not null check (pg_catalog.length(pg_catalog.btrim(name)) between 1 and 80),
  amount numeric(12, 3) not null check (amount >= 0),
  spent_at date not null default current_date,
  category text,
  created_at timestamptz not null default pg_catalog.now(),
  constraint expenses_id_user_unique unique (id, user_id),
  constraint expenses_commitment_belongs_to_user
    foreign key (commitment_id, user_id)
    references public.commitments (id, user_id)
    on delete set null (commitment_id)
);

-- 4. جدول دفعات الأقساط والالتزامات (commitment_payments) لتتبع حالة الدفع ومنع التكرار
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
  updated_at timestamptz not null default pg_catalog.now(),
  constraint commitment_payments_unique_cycle unique (commitment_id, due_date),
  constraint commitment_payments_commitment_belongs_to_user
    foreign key (commitment_id, user_id)
    references public.commitments (id, user_id)
    on delete cascade,
  constraint commitment_payments_expense_belongs_to_user
    foreign key (expense_id, user_id)
    references public.expenses (id, user_id)
    on delete set null (expense_id)
);

-- 5. جدول ملخص الجمعية (mizan_jamiyyah)
create table if not exists public.mizan_jamiyyah (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  title text not null check (pg_catalog.length(pg_catalog.btrim(title)) between 1 and 80),
  phase_label text not null default 'المرحلة الأولى',
  turn_number integer not null check (turn_number > 0),
  payout_amount numeric(12, 3) not null check (payout_amount >= 0),
  contribution_amount numeric(12, 3) not null check (contribution_amount >= 0),
  next_payment_date date not null,
  completed_payments integer not null default 0 check (completed_payments >= 0),
  total_payments integer not null check (total_payments > 0),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint mizan_jamiyyah_progress_valid
    check (completed_payments <= total_payments and turn_number <= total_payments)
);

-- تفعيل RLS على جميع الجداول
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
