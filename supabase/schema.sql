-- ============================================================
-- أكاديمية رواء — مخطط قاعدة البيانات (Supabase / PostgreSQL)
-- شغّلي هذا الملف مرة واحدة في: Supabase Dashboard → SQL Editor → Run
-- آمن لإعادة التشغيل: يستخدم IF NOT EXISTS و ON CONFLICT قدر الإمكان.
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- الحلقات ----------
create table if not exists public.circles (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  track text not null check (track in ('children','women','teachers')),
  capacity integer not null default 12 check (capacity between 1 and 200),
  schedule text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (name, track)
);

-- ---------- المشرفات ----------
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now()
);

-- ---------- طلبات التسجيل ----------
create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^RW-[A-Z0-9]{6}$'),
  student_name text not null check (char_length(trim(student_name)) >= 3),
  guardian_name text,
  whatsapp text not null check (whatsapp ~ '^\+[1-9][0-9]{7,14}$'),
  age integer not null check (age between 4 and 90),
  track text not null check (track in ('children','women','teachers')),
  memorization_level text not null check (memorization_level in ('beginner','some','intermediate','advanced','hafizah')),
  preferred_time text not null check (preferred_time in ('morning','afternoon','evening','flexible')),
  preferred_circle_id uuid references public.circles(id) on delete set null,
  assigned_circle_id uuid references public.circles(id) on delete set null,
  notes text check (notes is null or char_length(notes) <= 1000),
  status text not null default 'pending' check (status in ('pending','accepted','rejected','waitlist')),
  decision_reason text check (decision_reason is null or char_length(decision_reason) <= 500),
  decided_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (track <> 'children' or (guardian_name is not null and char_length(trim(guardian_name)) >= 3))
);

create index if not exists idx_applications_status on public.applications(status);
create index if not exists idx_applications_track on public.applications(track);
create index if not exists idx_applications_created on public.applications(created_at desc);
create index if not exists idx_applications_whatsapp on public.applications(whatsapp);

-- تحديث updated_at تلقائياً
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists trg_applications_touch on public.applications;
create trigger trg_applications_touch
  before update on public.applications
  for each row execute function public.touch_updated_at();

-- ---------- هل المستخدم الحالي مشرفة؟ ----------
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- ---------- تفعيل RLS ----------
alter table public.circles enable row level security;
alter table public.admins enable row level security;
alter table public.applications enable row level security;

-- الحلقات: قراءة عامة للحلقات النشطة فقط (لعرض المقاعد)، والإدارة للمشرفة
drop policy if exists circles_public_read on public.circles;
create policy circles_public_read on public.circles
  for select to anon, authenticated using (is_active = true or public.is_admin());

drop policy if exists circles_admin_write on public.circles;
create policy circles_admin_write on public.circles
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- المشرفات: كل مشرفة ترى صفها فقط
drop policy if exists admins_self_read on public.admins;
create policy admins_self_read on public.admins
  for select to authenticated using (user_id = auth.uid());

-- الطلبات: لا قراءة ولا إدخال ولا تعديل للعامة إطلاقاً.
-- الإدخال والمتابعة عبر دوال RPC أدناه، والقراءة/التعديل للمشرفة فقط.
drop policy if exists applications_admin_select on public.applications;
create policy applications_admin_select on public.applications
  for select to authenticated using (public.is_admin());

drop policy if exists applications_admin_update on public.applications;
create policy applications_admin_update on public.applications
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists applications_admin_delete on public.applications;
create policy applications_admin_delete on public.applications
  for delete to authenticated using (public.is_admin());

-- ---------- توليد رمز تسجيل فريد ----------
create or replace function public.generate_application_code()
returns text language plpgsql security definer set search_path = public as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- بلا أحرف ملتبسة
  candidate text;
  i integer;
begin
  loop
    candidate := 'RW-';
    for i in 1..6 loop
      candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.applications where code = candidate);
  end loop;
  return candidate;
end $$;

-- ---------- RPC: إرسال طلب تسجيل ----------
create or replace function public.submit_application(
  p_student_name text,
  p_guardian_name text,
  p_whatsapp text,
  p_age integer,
  p_track text,
  p_level text,
  p_preferred_time text,
  p_preferred_circle_id uuid default null,
  p_notes text default null
)
returns table (code text, status text, created_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare
  v_code text;
  v_phone text := regexp_replace(trim(coalesce(p_whatsapp,'')), '[\s\-()]', '', 'g');
begin
  if left(v_phone, 2) = '00' then v_phone := '+' || substr(v_phone, 3); end if;
  if char_length(trim(coalesce(p_student_name,''))) < 3 then
    raise exception 'INVALID_NAME';
  end if;
  if v_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'INVALID_PHONE';
  end if;
  if p_age is null or p_age < 4 or p_age > 90 then
    raise exception 'INVALID_AGE';
  end if;
  if p_track not in ('children','women','teachers') then
    raise exception 'INVALID_TRACK';
  end if;
  if p_track = 'children' and char_length(trim(coalesce(p_guardian_name,''))) < 3 then
    raise exception 'GUARDIAN_REQUIRED';
  end if;
  if p_level not in ('beginner','some','intermediate','advanced','hafizah') then
    raise exception 'INVALID_LEVEL';
  end if;
  if p_preferred_time not in ('morning','afternoon','evening','flexible') then
    raise exception 'INVALID_TIME';
  end if;
  if p_preferred_circle_id is not null and not exists (
    select 1 from public.circles c where c.id = p_preferred_circle_id and c.is_active and c.track = p_track
  ) then
    raise exception 'INVALID_CIRCLE';
  end if;
  -- منع إغراق بسيط: ٥ طلبات كحد أقصى من نفس الرقم خلال ساعة
  if (select count(*) from public.applications a
      where a.whatsapp = v_phone and a.created_at > now() - interval '1 hour') >= 5 then
    raise exception 'TOO_MANY_REQUESTS';
  end if;

  v_code := public.generate_application_code();
  return query
  insert into public.applications (
    code, student_name, guardian_name, whatsapp, age, track,
    memorization_level, preferred_time, preferred_circle_id, notes
  ) values (
    v_code, trim(p_student_name), nullif(trim(coalesce(p_guardian_name,'')),''),
    v_phone, p_age, p_track, p_level, p_preferred_time,
    p_preferred_circle_id, nullif(trim(coalesce(p_notes,'')),'')
  )
  returning applications.code, applications.status, applications.created_at;
end $$;

-- ---------- RPC: متابعة حالة الطلب (رمز + آخر ٤ أرقام) ----------
create or replace function public.track_application(p_code text, p_phone_last4 text)
returns table (
  code text, student_name text, track text, status text,
  decision_reason text, circle_name text, created_at timestamptz, decided_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select a.code, a.student_name, a.track, a.status,
         case when a.status = 'rejected' then a.decision_reason else null end,
         c.name, a.created_at, a.decided_at
  from public.applications a
  left join public.circles c on c.id = coalesce(a.assigned_circle_id, a.preferred_circle_id)
  where a.code = upper(trim(p_code))
    and right(a.whatsapp, 4) = trim(p_phone_last4)
    and trim(p_phone_last4) ~ '^[0-9]{4}$';
$$;


-- ---------- RPC: مقاعد الحلقات للزوار (أعداد فقط، بلا أي بيانات طالبات) ----------
create or replace function public.circle_seats()
returns table (circle_id uuid, accepted_count bigint)
language sql stable security definer set search_path = public as $$
  select c.id, count(a.id) filter (where a.status = 'accepted')
  from public.circles c
  left join public.applications a on a.assigned_circle_id = c.id
  where c.is_active
  group by c.id;
$$;
revoke all on function public.circle_seats() from public;
grant execute on function public.circle_seats() to anon, authenticated;

-- منح التنفيذ للزوار (الدوال نفسها تتحقق من المدخلات، والجداول مغلقة بـ RLS)
revoke all on function public.submit_application(text,text,text,integer,text,text,text,uuid,text) from public;
revoke all on function public.track_application(text,text) from public;
grant execute on function public.submit_application(text,text,text,integer,text,text,text,uuid,text) to anon, authenticated;
grant execute on function public.track_application(text,text) to anon, authenticated;
revoke all on function public.generate_application_code() from public, anon, authenticated;

-- ---------- حلقات ابتدائية (عدّليها من لوحة الإدارة أو هنا) ----------
insert into public.circles (name, track, capacity, schedule) values
  ('حلقة البراعم — تأسيس', 'children', 12, 'الأحد والثلاثاء والخميس — عصراً'),
  ('حلقة الناشئات — حفظ ومراجعة', 'children', 12, 'السبت والاثنين والأربعاء — عصراً'),
  ('حلقة النساء — حفظ جديد', 'women', 15, 'الأحد والثلاثاء — مساءً'),
  ('حلقة النساء — مراجعة وتثبيت', 'women', 15, 'الاثنين والأربعاء — صباحاً'),
  ('حلقة إعداد المعلمات', 'teachers', 10, 'السبت — مساءً')
on conflict (name, track) do nothing;

-- ============================================================
-- بعد تشغيل هذا الملف:
-- ١) أنشئي مستخدم الأدمن من: Authentication → Users → Add user
--    (بريدك وكلمة مرور قوية، وفعّلي Auto Confirm)
-- ٢) ثم شغّلي السطر التالي بعد استبدال البريد ببريدك:
--
-- insert into public.admins (user_id, email)
-- select id, email from auth.users where email = 'YOUR-EMAIL@example.com'
-- on conflict (user_id) do nothing;
-- ============================================================
