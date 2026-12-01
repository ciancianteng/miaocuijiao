-- MCJ CS attendance + payroll closed-loop (backward compatible).
-- Does NOT backfill historical punches or rewrite historical payroll amounts.

create extension if not exists pgcrypto;

-- Leave / rest-day requests (admin approve)
create table if not exists public.cs_attendance_leaves (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.profiles(id),
  leave_date date not null,
  leave_type text not null default 'personal'
    check (leave_type in ('personal','sick','rest','other','annual')),
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','cancelled')),
  reason text not null default '',
  admin_note text not null default '',
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_cs_attendance_leaves_service_date
  on public.cs_attendance_leaves(service_id, leave_date desc);
create index if not exists idx_cs_attendance_leaves_month_status
  on public.cs_attendance_leaves(leave_date, status);

-- Admin attendance ops audit (补卡 / 修正 / 异常确认 / 请假审批)
create table if not exists public.cs_attendance_admin_logs (
  id uuid primary key default gen_random_uuid(),
  service_id uuid references public.profiles(id),
  action text not null,
  target_type text not null default '',
  target_id text not null default '',
  work_date date,
  before_json jsonb not null default '{}'::jsonb,
  after_json jsonb not null default '{}'::jsonb,
  reason text not null default '',
  operator_id uuid references public.profiles(id),
  operator_name text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists idx_cs_attendance_admin_logs_service
  on public.cs_attendance_admin_logs(service_id, created_at desc);

-- Payroll: keep config snapshot + receipt confirm (safe add-column)
alter table public.staff_payrolls
  add column if not exists config_snapshot jsonb not null default '{}'::jsonb;
alter table public.staff_payrolls
  add column if not exists adjust_reason text not null default '';
alter table public.staff_payrolls
  add column if not exists adjust_amount_rm numeric(12,2) not null default 0;
alter table public.staff_payrolls
  add column if not exists receipt_confirmed_at timestamptz;
alter table public.staff_payrolls
  add column if not exists receipt_confirmed_by uuid references public.profiles(id);
alter table public.staff_payrolls
  add column if not exists payment_registered_at timestamptz;
alter table public.staff_payrolls
  add column if not exists payment_registered_by uuid references public.profiles(id);
alter table public.staff_payrolls
  add column if not exists payment_voucher_path text not null default '';

comment on column public.staff_payrolls.config_snapshot is
  'Frozen salary rules at confirm time; later global/staff config edits must not rewrite this payroll.';
comment on column public.staff_payrolls.payment_registered_at is
  'Admin marked offline payment registered (not auto bank success).';
comment on column public.staff_payrolls.receipt_confirmed_at is
  'Customer-service confirmed funds received.';

grant select, insert, update, delete on public.cs_attendance_leaves to service_role;
grant select, insert, update, delete on public.cs_attendance_admin_logs to service_role;

notify pgrst, 'reload schema';
