-- ============================================================================
-- PixelForge — Supabase schema
-- Supabase Dashboard → SQL Editor → paste → Run
-- ============================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------- helpers
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

-- ============================================================================
-- 1. PROFILES (admin users)
-- ============================================================================
create table if not exists public.profiles (
  id          uuid primary key references auth.users on delete cascade,
  email       text,
  full_name   text,
  role        text not null default 'user' check (role in ('user', 'admin')),
  created_at  timestamptz default now()
);

-- login pe profile auto-ban jaye
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name',''), 'user')
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- "kya current user admin hai" — saari policies isi ko use karti hain
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- ============================================================================
-- 2. PLANS + ADDONS
-- ============================================================================
create table if not exists public.plans (
  id             uuid primary key default gen_random_uuid(),
  slug           text unique not null,
  name           text not null,
  service_type   text not null default 'website' check (service_type in ('website', 'resume')),
  price          integer not null default 0,
  old_price      integer,
  delivery_days  integer default 3,
  delivery_label text,
  pages          integer default 1,
  pages_label    text,
  badge          text,
  features       jsonb default '[]'::jsonb,
  is_popular     boolean default false,
  is_active      boolean default true,
  sort_order     integer default 0,
  created_at     timestamptz default now()
);
create index if not exists plans_service_idx on public.plans (service_type, sort_order);

create table if not exists public.addons (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  price       integer not null default 0,
  description text,
  is_active   boolean default true,
  sort_order  integer default 0
);

-- ============================================================================
-- 3. LEADS (order form submissions) — sabse important table
-- ============================================================================
create table if not exists public.leads (
  id              uuid primary key default gen_random_uuid(),
  tracking_id     text unique not null,

  -- contact
  full_name       text not null,
  email           text not null,
  whatsapp        text not null,
  city            text,
  contact_time    text,
  source          text,

  -- plan + money
  service_type    text not null default 'website' check (service_type in ('website', 'resume')),
  plan_id         uuid references public.plans(id) on delete set null,
  plan_snapshot   jsonb,
  addons          jsonb default '[]'::jsonb,
  referral_code   text,
  total_amount    numeric(10, 2) default 0,
  advance_amount  numeric(10, 2) default 0,
  final_amount    numeric(10, 2) default 0,
  advance_paid    boolean default false,
  advance_paid_at timestamptz,
  final_paid      boolean default false,
  final_paid_at   timestamptz,

  -- portfolio content
  profession_title text,
  bio              text,
  skills           jsonb default '[]'::jsonb,
  education        jsonb default '[]'::jsonb,
  experience       jsonb default '[]'::jsonb,
  projects         jsonb default '[]'::jsonb,
  certifications   jsonb default '[]'::jsonb,
  social_links     jsonb default '{}'::jsonb,
  theme_pref       text,
  style_pref       text,
  domain_pref      text,
  notes            text,
  needs_content    boolean default false,

  -- files
  resume_url    text,
  avatar_url    text,
  extra_images  jsonb default '[]'::jsonb,

  -- pipeline
  status        text not null default 'new',
  -- new | contacted | in_progress | demo_sent | advance_paid | revisions | approved | live | cancelled
  demo_url      text,
  admin_notes   jsonb default '[]'::jsonb,
  priority      integer default 0,

  created_at    timestamptz default now(),
  updated_at    timestamptz default now()
);

drop trigger if exists leads_touch on public.leads;
create trigger leads_touch before update on public.leads
for each row execute function public.touch_updated_at();

create index if not exists leads_created_idx  on public.leads (created_at desc);
create index if not exists leads_status_idx   on public.leads (status);
create index if not exists leads_service_idx  on public.leads (service_type, created_at desc);
create index if not exists leads_tracking_idx on public.leads (tracking_id);

-- Enforce service_type consistency & guarantee zero add-ons on Resume orders
create or replace function public.normalize_lead_service()
returns trigger language plpgsql set search_path = public as $$
declare
  v_plan_svc text;
begin
  if NEW.plan_id is not null then
    select service_type into v_plan_svc from public.plans where id = NEW.plan_id;
  end if;

  if v_plan_svc in ('website', 'resume') then
    NEW.service_type := v_plan_svc;
  elsif coalesce(NEW.plan_snapshot->>'service_type', '') in ('website', 'resume') then
    NEW.service_type := NEW.plan_snapshot->>'service_type';
  elsif coalesce(NEW.plan_snapshot->>'slug', '') like 'resume-%' then
    NEW.service_type := 'resume';
  elsif NEW.service_type is null or NEW.service_type not in ('website', 'resume') then
    NEW.service_type := 'website';
  end if;

  if NEW.service_type = 'resume' then
    NEW.addons := '[]'::jsonb;
  end if;

  return NEW;
end;
$$;

drop trigger if exists leads_normalize_service on public.leads;
create trigger leads_normalize_service
before insert or update on public.leads
for each row execute function public.normalize_lead_service();

-- Server-side security guard: lock initial status, payment flags & authoritative totals
create or replace function public.enforce_new_lead_defaults()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_plan         public.plans%rowtype;
  v_plan_slug    text := lower(trim(coalesce(NEW.plan_snapshot->>'slug', '')));
  v_addon_total  numeric(10, 2) := 0;
  v_total_paise  integer;
  v_first_paise  integer;
  v_second_paise integer;
  v_addon_ids    uuid[];
begin
  if not public.is_admin() then
    NEW.status          := 'new';
    NEW.advance_paid    := false;
    NEW.final_paid      := false;
    NEW.advance_paid_at := null;
    NEW.final_paid_at   := null;
    NEW.admin_notes     := '[]'::jsonb;
    NEW.demo_url        := null;

    if NEW.plan_id is not null then
      select * into v_plan from public.plans where id = NEW.plan_id and is_active = true limit 1;
    end if;
    if not found and v_plan_slug <> '' then
      select * into v_plan from public.plans where slug = v_plan_slug and is_active = true limit 1;
    end if;

    if not found then
      raise exception 'Invalid or inactive plan selected.';
    end if;

    NEW.plan_id      := v_plan.id;
    NEW.service_type := v_plan.service_type;
    NEW.plan_snapshot := jsonb_build_object(
      'id', v_plan.id,
      'slug', v_plan.slug,
      'name', v_plan.name,
      'service_type', v_plan.service_type,
      'price', v_plan.price,
      'delivery_days', v_plan.delivery_days,
      'delivery_label', v_plan.delivery_label,
      'pages', v_plan.pages,
      'pages_label', v_plan.pages_label,
      'badge', v_plan.badge
    );

    if NEW.service_type = 'resume' then
      NEW.addons := '[]'::jsonb;
    elsif jsonb_typeof(NEW.addons) = 'array' and jsonb_array_length(NEW.addons) > 0 then
      select array_agg((elem->>'id')::uuid)
      into v_addon_ids
      from jsonb_array_elements(NEW.addons) as elem
      where coalesce(elem->>'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

      if v_addon_ids is not null then
        select coalesce(sum(a.price), 0),
               coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'price', a.price) order by a.sort_order), '[]'::jsonb)
        into v_addon_total, NEW.addons
        from public.addons a
        where a.id = any(v_addon_ids) and a.is_active = true;
      else
        NEW.addons := '[]'::jsonb;
      end if;
    else
      NEW.addons := '[]'::jsonb;
    end if;

    v_total_paise  := round((coalesce(v_plan.price, 0) + coalesce(v_addon_total, 0)) * 100);
    v_first_paise  := floor(v_total_paise / 2.0);
    v_second_paise := v_total_paise - v_first_paise;
    NEW.total_amount   := v_total_paise / 100.0;
    NEW.advance_amount := v_first_paise / 100.0;
    NEW.final_amount   := v_second_paise / 100.0;
  end if;

  return NEW;
end;
$$;

drop trigger if exists trg_enforce_new_lead_defaults on public.leads;
create trigger trg_enforce_new_lead_defaults
before insert on public.leads
for each row execute function public.enforce_new_lead_defaults();

-- Safe 24h duplicate lead check (replaces anonymous SELECT on leads)
create or replace function public.has_recent_lead(p_email text, p_whatsapp text)
returns boolean
language sql security definer set search_path = public as $$
  select exists (
    select 1 from public.leads
    where created_at >= now() - interval '24 hours'
      and (
        (coalesce(trim(p_email), '') <> '' and lower(email) = lower(trim(p_email)))
        or (coalesce(regexp_replace(p_whatsapp, '\D', '', 'g'), '') <> ''
            and right(regexp_replace(whatsapp, '\D', '', 'g'), 10) = right(regexp_replace(p_whatsapp, '\D', '', 'g'), 10))
      )
  );
$$;
revoke all on function public.has_recent_lead(text, text) from public;
grant execute on function public.has_recent_lead(text, text) to anon, authenticated;

-- ============================================================================
-- 3.5. PAYMENTS (Razorpay server-verified payment ledger — anti-fake/anti-replay)
--      ONLY server-side Edge Function (service_role) or admin (is_admin()) can write.
--      Public/anon users CANNOT read, insert, or fake payment status.
-- ============================================================================
create table if not exists public.payments (
  id                  uuid primary key default gen_random_uuid(),
  lead_id             uuid references public.leads(id) on delete set null,
  tracking_id         text not null,
  email               text not null,
  stage               text not null check (stage in ('advance', 'final')),
  amount_paise        integer not null check (amount_paise > 0),
  amount_rupees       numeric(10, 2) not null,
  currency            text not null default 'INR',
  razorpay_payment_id text unique not null,
  razorpay_order_id   text,
  method              text,
  status              text not null default 'pending' check (status in ('pending', 'verified', 'rejected')),
  verified_by         text default 'pending', -- 'razorpay_api' | 'admin' | 'pending'
  verified_at         timestamptz,
  created_at          timestamptz default now()
);

create index if not exists payments_tracking_idx on public.payments (tracking_id);
create index if not exists payments_created_idx  on public.payments (created_at desc);

-- ============================================================================
-- 4. PROJECTS (public portfolio showcase)
-- ============================================================================
create table if not exists public.projects (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  slug          text unique,
  category      text,
  client_type   text,
  description   text,
  tech          jsonb default '[]'::jsonb,
  thumbnail_url text,
  gallery       jsonb default '[]'::jsonb,
  demo_url      text,
  is_featured   boolean default false,
  is_published  boolean default true,
  sort_order    integer default 0,
  created_at    timestamptz default now()
);

-- ============================================================================
-- 5. REVIEWS
-- ============================================================================
create table if not exists public.reviews (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  email        text,
  rating       smallint not null check (rating between 1 and 5),
  comment      text not null,
  photo_url    text,
  project_link text,
  plan_name    text,
  status       text not null default 'pending',  -- pending | approved | rejected
  is_featured  boolean default false,
  created_at   timestamptz default now(),
  approved_at  timestamptz
);
create index if not exists reviews_status_idx on public.reviews (status, created_at desc);

-- ============================================================================
-- 6. MESSAGES / CALLBACKS / SUBSCRIBERS
-- ============================================================================
create table if not exists public.messages (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  email      text,
  whatsapp   text,
  subject    text,
  message    text not null,
  is_read    boolean default false,
  created_at timestamptz default now()
);

create table if not exists public.callbacks (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  whatsapp       text not null,
  preferred_time text,
  note           text,
  status         text default 'pending',
  created_at     timestamptz default now()
);

create table if not exists public.subscribers (
  id         uuid primary key default gen_random_uuid(),
  email      text unique not null,
  created_at timestamptz default now()
);

-- ============================================================================
-- 6.5. SPAM PROTECTION (RATE LIMITING)
-- ============================================================================
create or replace function public.check_rate_limit()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  recent_count int;
  check_email text;
begin
  if TG_TABLE_NAME = 'leads' or TG_TABLE_NAME = 'messages' or TG_TABLE_NAME = 'reviews' then
    check_email := lower(trim(coalesce(NEW.email, '')));
    if check_email <> '' then
      execute format('select count(*) from public.%I where lower(email) = $1 and created_at > now() - interval ''24 hours''', TG_TABLE_NAME)
      into recent_count
      using check_email;
      
      if recent_count >= 5 then
        raise exception 'Rate limit exceeded: Please try again after 24 hours.';
      end if;
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists leads_rate_limit on public.leads;
create trigger leads_rate_limit before insert on public.leads
for each row execute function public.check_rate_limit();

drop trigger if exists messages_rate_limit on public.messages;
create trigger messages_rate_limit before insert on public.messages
for each row execute function public.check_rate_limit();

drop trigger if exists reviews_rate_limit on public.reviews;
create trigger reviews_rate_limit before insert on public.reviews
for each row execute function public.check_rate_limit();

-- ============================================================================
-- 7. SITE CONTENT + SETTINGS + LOGS
-- ============================================================================
create table if not exists public.site_content (
  id          uuid primary key default gen_random_uuid(),
  page_key    text not null,
  section_key text not null,
  content     jsonb not null default '{}'::jsonb,
  updated_at  timestamptz default now(),
  unique (page_key, section_key)
);
drop trigger if exists content_touch on public.site_content;
create trigger content_touch before update on public.site_content
for each row execute function public.touch_updated_at();

create table if not exists public.settings (
  id         uuid primary key default gen_random_uuid(),
  key        text unique not null,
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz default now()
);
drop trigger if exists settings_touch on public.settings;
create trigger settings_touch before update on public.settings
for each row execute function public.touch_updated_at();

create table if not exists public.activity_logs (
  id         uuid primary key default gen_random_uuid(),
  admin_id   uuid references public.profiles(id) on delete set null,
  action     text,
  entity     text,
  entity_id  text,
  meta       jsonb,
  created_at timestamptz default now()
);

-- ============================================================================
-- 7.5 PUBLIC TRACKING LOOKUP (track.html)
--     Public 'leads' table read RLS allow nahi karta (sirf admin).
--     Isliye ek security-definer function: sirf exact tracking_id + email
--     match hone par limited, safe columns return karta hai.
-- ============================================================================
drop function if exists public.get_lead_status(text, text);
create or replace function public.get_lead_status(p_tracking_id text, p_email text)
returns table (
  tracking_id     text,
  full_name       text,
  status          text,
  demo_url        text,
  advance_amount  numeric(10, 2),
  final_amount    numeric(10, 2),
  advance_paid    boolean,
  final_paid      boolean,
  advance_paid_at timestamptz,
  final_paid_at   timestamptz,
  plan_name       text,
  service_type    text,
  created_at      timestamptz
)
language sql security definer set search_path = public as $$
  select l.tracking_id, l.full_name, l.status, l.demo_url,
         l.advance_amount, l.final_amount, l.advance_paid, l.final_paid,
         l.advance_paid_at, l.final_paid_at,
         coalesce(l.plan_snapshot->>'name', ''),
         coalesce(l.service_type, l.plan_snapshot->>'service_type',
           case when coalesce(l.plan_snapshot->>'slug', '') like 'resume-%' then 'resume' else 'website' end),
         l.created_at
  from public.leads l
  where upper(l.tracking_id) = upper(trim(p_tracking_id))
    and lower(l.email) = lower(trim(p_email))
  limit 1;
$$;

grant execute on function public.get_lead_status(text, text) to anon, authenticated;

-- ============================================================================
-- 7.6 SAFE PUBLIC UTR SUBMISSION RPC (track.html — Direct PhonePe UPI)
--     Public NEVER marks payment verified! Only inserts a 'pending' row
--     after checking exact 12-digit UTR, valid order+email, and anti-replay.
--     Admin verifies in PhonePe app and clicks "Verify & Mark Paid".
-- ============================================================================
create or replace function public.submit_upi_utr(
  p_tracking_id text,
  p_email       text,
  p_stage       text,
  p_utr         text
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_lead         public.leads%rowtype;
  v_utr          text := regexp_replace(coalesce(p_utr, ''), '\s+', '', 'g');
  v_stage        text := lower(trim(coalesce(p_stage, '')));
  v_sum_amt      numeric(10, 2);
  v_total_paise  integer;
  v_first_paise  integer;
  v_second_paise integer;
  v_amt_paise    integer;
begin
  if v_stage not in ('advance', 'final') then
    return jsonb_build_object('ok', false, 'error', 'Invalid payment stage.');
  end if;

  if v_utr !~ '^[0-9]{12}$' then
    return jsonb_build_object('ok', false, 'error', 'Please enter a valid 12-digit UTR / Transaction ID.');
  end if;

  select * into v_lead
  from public.leads
  where upper(tracking_id) = upper(trim(p_tracking_id))
    and lower(email) = lower(trim(p_email))
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Order not found for this Tracking ID and email.');
  end if;

  if v_stage = 'advance' and coalesce(v_lead.advance_paid, false) then
    return jsonb_build_object('ok', false, 'error', 'Advance payment is already verified.');
  end if;
  if v_stage = 'final' and not coalesce(v_lead.advance_paid, false) then
    return jsonb_build_object('ok', false, 'error', 'Advance payment must be verified first.');
  end if;
  if v_stage = 'final' and coalesce(v_lead.final_paid, false) then
    return jsonb_build_object('ok', false, 'error', 'Final payment is already verified.');
  end if;

  if exists (select 1 from public.payments where razorpay_payment_id = v_utr) then
    return jsonb_build_object('ok', false, 'error', 'This UTR has already been submitted.');
  end if;

  v_sum_amt := coalesce(v_lead.advance_amount, 0) + coalesce(v_lead.final_amount, 0);
  if v_sum_amt <= 0 then
    v_sum_amt := coalesce(v_lead.total_amount, 0);
  end if;
  v_total_paise  := round(v_sum_amt * 100);
  v_first_paise  := floor(v_total_paise / 2.0);
  v_second_paise := v_total_paise - v_first_paise;
  v_amt_paise    := case when v_stage = 'advance' then v_first_paise else v_second_paise end;

  if v_amt_paise <= 0 then
    return jsonb_build_object('ok', false, 'error', 'Invalid order amount.');
  end if;

  insert into public.payments (
    lead_id, tracking_id, email, stage, amount_paise, amount_rupees,
    currency, razorpay_payment_id, method, status, verified_by
  ) values (
    v_lead.id, v_lead.tracking_id, lower(trim(p_email)), v_stage,
    v_amt_paise, v_amt_paise / 100.0, 'INR', v_utr, 'upi', 'pending', 'pending'
  );

  return jsonb_build_object(
    'ok', true,
    'utr', v_utr,
    'stage', v_stage,
    'amount_rupees', v_amt_paise / 100.0
  );
end;
$$;

revoke all on function public.submit_upi_utr(text, text, text, text) from public;
grant execute on function public.submit_upi_utr(text, text, text, text) to anon, authenticated;

-- ============================================================================
-- 8. ROW LEVEL SECURITY
--    Rule: public sirf wahi padh sakta hai jo publish hua ho.
--          Likhna sirf forms me (insert), aur admin ko sab.
-- ============================================================================
alter table public.profiles      enable row level security;
alter table public.plans         enable row level security;
alter table public.addons        enable row level security;
alter table public.leads         enable row level security;
alter table public.payments      enable row level security;
alter table public.projects      enable row level security;
alter table public.reviews       enable row level security;
alter table public.messages      enable row level security;
alter table public.callbacks     enable row level security;
alter table public.subscribers   enable row level security;
alter table public.site_content  enable row level security;
alter table public.settings      enable row level security;
alter table public.activity_logs enable row level security;

-- profiles: apna record khud padh sake (role self-update STRICTLY blocked)
drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles
  for select using (auth.uid() = id);
revoke update (role) on public.profiles from anon, authenticated;
revoke insert, update, delete on public.profiles from anon, authenticated;

-- plans / addons: public read (active only), admin write
drop policy if exists "plans read" on public.plans;
create policy "plans read" on public.plans for select using (is_active = true or public.is_admin());
drop policy if exists "plans write" on public.plans;
create policy "plans write" on public.plans for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "addons read" on public.addons;
create policy "addons read" on public.addons for select using (is_active = true or public.is_admin());
drop policy if exists "addons write" on public.addons;
create policy "addons write" on public.addons for all using (public.is_admin()) with check (public.is_admin());

-- projects: sirf published public ko
drop policy if exists "projects read" on public.projects;
create policy "projects read" on public.projects for select using (is_published = true or public.is_admin());
drop policy if exists "projects write" on public.projects;
create policy "projects write" on public.projects for all using (public.is_admin()) with check (public.is_admin());

-- reviews: approved public ko, koi bhi submit kar sakta hai (pending hi banega)
drop policy if exists "reviews read" on public.reviews;
create policy "reviews read" on public.reviews
  for select using (status = 'approved' or public.is_admin());
drop policy if exists "reviews insert" on public.reviews;
create policy "reviews insert" on public.reviews
  for insert with check (status = 'pending');   -- koi khud ko approve nahi kar sakta
drop policy if exists "reviews manage" on public.reviews;
create policy "reviews manage" on public.reviews
  for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists "reviews delete" on public.reviews;
create policy "reviews delete" on public.reviews for delete using (public.is_admin());

-- payments: sirf admin padh/manage kar sakta hai (public insert/update STRICTLY blocked!)
drop policy if exists "payments admin" on public.payments;
create policy "payments admin" on public.payments
  for all using (public.is_admin()) with check (public.is_admin());

-- leads: anyone insert (forced safe initial state), zero anon SELECT/UPDATE/DELETE
drop policy if exists "anon_select_leads" on public.leads;
revoke select, update, delete on public.leads from anon;
drop policy if exists "leads insert" on public.leads;
create policy "leads insert" on public.leads
  for insert with check (
    status = 'new'
    and coalesce(advance_paid, false) = false
    and coalesce(final_paid, false) = false
    and coalesce(admin_notes, '[]'::jsonb) = '[]'::jsonb
  );
drop policy if exists "leads admin" on public.leads;
create policy "leads admin" on public.leads for select using (public.is_admin());
drop policy if exists "leads update" on public.leads;
create policy "leads update" on public.leads for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists "leads delete" on public.leads;
create policy "leads delete" on public.leads for delete using (public.is_admin());

-- messages / callbacks / subscribers: insert sabko, read admin ko
drop policy if exists "msg insert" on public.messages;
create policy "msg insert" on public.messages for insert with check (true);
drop policy if exists "msg admin" on public.messages;
create policy "msg admin" on public.messages for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "cb insert" on public.callbacks;
create policy "cb insert" on public.callbacks for insert with check (true);
drop policy if exists "cb admin" on public.callbacks;
create policy "cb admin" on public.callbacks for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "sub insert" on public.subscribers;
create policy "sub insert" on public.subscribers for insert with check (true);
drop policy if exists "sub admin" on public.subscribers;
create policy "sub admin" on public.subscribers for all using (public.is_admin()) with check (public.is_admin());

-- content / settings: public read, admin write
drop policy if exists "content read" on public.site_content;
create policy "content read" on public.site_content for select using (true);
drop policy if exists "content write" on public.site_content;
create policy "content write" on public.site_content for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "settings read" on public.settings;
create policy "settings read" on public.settings for select using (true);
drop policy if exists "settings write" on public.settings;
create policy "settings write" on public.settings for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "logs admin" on public.activity_logs;
create policy "logs admin" on public.activity_logs for all using (public.is_admin()) with check (public.is_admin());

-- ============================================================================
-- 9. STORAGE BUCKETS
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('resumes','resumes',false, 5242880, '{"application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document"}'),
  ('avatars','avatars',false, 3145728, '{"image/jpeg","image/png","image/webp"}'),
  ('project-media','project-media',true, 10485760, '{"image/jpeg","image/png","image/webp","video/mp4"}'),
  ('site-assets','site-assets',true, 5242880, '{"image/jpeg","image/png","image/webp","image/svg+xml"}')
on conflict (id) do update set 
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- upload sabko allowed (order form), padhna sirf admin (signed URL se)
drop policy if exists "upload private" on storage.objects;
create policy "upload private" on storage.objects
  for insert with check (bucket_id in ('resumes','avatars'));

drop policy if exists "read private admin" on storage.objects;
create policy "read private admin" on storage.objects
  for select using (
    bucket_id in ('project-media','site-assets')
    or (bucket_id in ('resumes','avatars') and public.is_admin())
  );

drop policy if exists "admin manage media" on storage.objects;
create policy "admin manage media" on storage.objects
  for all using (public.is_admin()) with check (public.is_admin());

-- ============================================================================
-- 10. SEED DATA
-- ============================================================================
insert into public.plans (slug,name,service_type,price,old_price,delivery_days,delivery_label,pages,pages_label,badge,features,is_popular,sort_order) values
('basic','Basic','website',2499,3999,3,null,1,null,null,
 '["Single page portfolio","Mobile + desktop responsive","About, skills, projects, contact","WhatsApp button","Free SSL + Vercel hosting setup","2 revision rounds"]'::jsonb,
 false,1),
('standard','Standard','website',4999,7499,4,null,4,null,'Most Popular',
 '["4 pages (Home, About, Projects, Contact)","Custom colour theme","Working contact form","Resume download button","Basic SEO + Google indexing","Scroll animations","Unlimited demo revisions"]'::jsonb,
 true,2),
('pro','Pro','website',8999,12999,6,null,8,null,null,
 '["Up to 8 pages","Custom design from scratch","Blog or case-study section","Admin panel to edit content","Advanced SEO + analytics","Custom domain setup","1 year free small changes"]'::jsonb,
 false,3),
('resume-basic','Basic Resume','resume',49,null,1,'24 hrs',1,'1',null,
 '["1-page ATS-friendly resume","Clean single-column professional layout","Print-ready PDF file","1 free revision","Delivery in 24 hours"]'::jsonb,
 false,10),
('resume-recommended','Recommended Resume','resume',99,null,1,'24 hrs',2,'1–2','Recommended',
 '["Everything in Basic","100% ATS keyword optimization","Impact-focused role phrasing & metrics","Tailored format for Fresher or Experienced","Editable Word (.docx) + Print-ready PDF","3 free revisions"]'::jsonb,
 true,20),
('resume-advance','Advance Resume','resume',149,null,1,'12–24 hrs',2,'1–2',null,
 '["Everything in Recommended","Full content rewrite & achievement polish","Matching ATS Cover Letter included","LinkedIn headline & About optimization","Priority express delivery (12–24 hrs)","Unlimited revisions for 7 days"]'::jsonb,
 false,30)
on conflict (slug) do nothing;

insert into public.addons (name,price,description,sort_order) values
('Extra page',699,'Ek additional page design + build',1),
('Custom domain setup',499,'Domain buy karne me help + DNS setup',2),
('Blog section',1499,'Blog list + post pages',3),
('Google Analytics',399,'Analytics + search console setup',4),
('Rush delivery',999,'48 ghante me demo',5)
on conflict do nothing;

insert into public.settings (key,value) values
('socials','{"instagram":"https://instagram.com/yourhandle","facebook":"https://facebook.com/yourpage","github":"https://github.com/yourhandle","linkedin":"https://linkedin.com/in/yourhandle"}'::jsonb),
('business','{"whatsapp":"919999999999","email":"hello@pixelforge.in","hours":"Mon-Sat, 10am-9pm IST"}'::jsonb),
('maintenance','{"enabled":false,"message":"We are updating the site. Back in a bit."}'::jsonb),
('theme','{"canvas":true,"animations":"full"}'::jsonb)
on conflict (key) do nothing;

-- ============================================================================
-- 11. TRACK ORDER — public ko poori leads table nahi dikhti (RLS blocks it).
--     Ye function tracking_id + email match hone par SIRF limited fields deta hai.
--     SECURITY DEFINER = RLS bypass karta hai, par sirf apna data return karta hai.
-- ============================================================================
drop function if exists public.track_order(text, text);
create or replace function public.track_order(p_tracking_id text, p_email text)
returns table (
  tracking_id  text,
  status       text,
  demo_url     text,
  plan_name    text,
  service_type text,
  total_amount numeric(10, 2),
  advance_paid boolean,
  final_paid   boolean,
  created_at   timestamptz
)
language sql security definer set search_path = public as $$
  select l.tracking_id, l.status, l.demo_url,
         coalesce(l.plan_snapshot->>'name', ''),
         coalesce(l.service_type, l.plan_snapshot->>'service_type',
           case when coalesce(l.plan_snapshot->>'slug', '') like 'resume-%' then 'resume' else 'website' end),
         l.total_amount, l.advance_paid, l.final_paid, l.created_at
  from public.leads l
  where upper(l.tracking_id) = upper(trim(p_tracking_id))
    and lower(l.email) = lower(trim(p_email))
  limit 1;
$$;

revoke all on function public.track_order(text, text) from public;
grant execute on function public.track_order(text, text) to anon, authenticated;

-- ============================================================================
-- DONE. Ab admin user banayein:
--   Authentication → Users → Add user (email + password)
--   Phir: update public.profiles set role='admin' where email='aapka@email.com';
-- ============================================================================

-- ============================================================================
-- 11. EMAIL NOTIFICATIONS VIA PG_NET (WEBHOOK)
-- ============================================================================
create extension if not exists "pg_net";

-- IMPORTANT: Do NOT hardcode your EmailJS private accessToken in SQL or Git!
-- Store it in Supabase Vault (vault.decrypted_secrets) as 'emailjs_access_token'
-- or move email sending to a Supabase Edge Function using environment secrets.
create or replace function public.send_order_email()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  payload_admin jsonb;
  payload_client jsonb;
  emailjs_token text;
begin
  select decrypted_secret into emailjs_token
  from vault.decrypted_secrets
  where name = 'emailjs_access_token'
  limit 1;

  if emailjs_token is null or emailjs_token = '' then
    return NEW;
  end if;

  -- To Admin
  payload_admin := jsonb_build_object(
    'service_id', 'service_4jkbsfo',
    'template_id', 'template_ihpt477',
    'user_id', 'GIbeIviQo1ehc1gxX',
    'accessToken', emailjs_token,
    'template_params', jsonb_build_object(
      'tracking_id', NEW.tracking_id,
      'name', NEW.full_name,
      'email', NEW.email,
      'whatsapp', NEW.whatsapp,
      'plan', coalesce(NEW.plan_snapshot->>'name', ''),
      'total', NEW.total_amount,
      'advance', NEW.advance_amount,
      'final', NEW.final_amount
    )
  );

  perform net.http_post(
    url := 'https://api.emailjs.com/api/v1.0/email/send',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := payload_admin
  );

  -- To Client
  payload_client := jsonb_build_object(
    'service_id', 'service_4jkbsfo',
    'template_id', 'template_ihpt477',
    'user_id', 'GIbeIviQo1ehc1gxX',
    'accessToken', emailjs_token,
    'template_params', jsonb_build_object(
      'tracking_id', NEW.tracking_id,
      'name', NEW.full_name,
      'email', NEW.email,
      'whatsapp', NEW.whatsapp,
      'plan', coalesce(NEW.plan_snapshot->>'name', ''),
      'total', NEW.total_amount,
      'advance', NEW.advance_amount,
      'final', NEW.final_amount,
      'track_url', 'https://folioo-omega.vercel.app/track.html?id=' || NEW.tracking_id
    )
  );

  perform net.http_post(
    url := 'https://api.emailjs.com/api/v1.0/email/send',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := payload_client
  );

  return NEW;
end;
$$;

drop trigger if exists send_order_email_trigger on public.leads;
create trigger send_order_email_trigger
after insert on public.leads
for each row execute function public.send_order_email();

