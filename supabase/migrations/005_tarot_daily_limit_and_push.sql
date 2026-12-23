-- ============================================
-- 오늘의 타로 하루 1회 제한 + 아침 알림 구독
--   - tarot_daily_draws        : 계정(익명 포함)별·날짜별로 뽑은 카드 3장
--   - tarot_push_subscriptions : 아침 알림을 켠 브라우저(웹 푸시 구독)
--
-- 하루의 기준은 한국 시간(Asia/Seoul) 자정입니다.
-- 관리자(tarot_admins)는 제한이 없고 뽑은 기록도 남기지 않습니다.
-- 두 테이블 모두 RLS 정책이 없어 클라이언트가 직접 읽고 쓸 수 없고, 아래 함수로만 접근합니다.
-- 실행: Dashboard → SQL Editor 에 붙여 넣고 실행 (002 실행 후)
-- ============================================

/* ───────── 하루 1회 뽑기 ───────── */

create table if not exists public.tarot_daily_draws (
  user_id     uuid not null references auth.users(id) on delete cascade,
  draw_date   date not null,
  cards       text[] not null,                         -- 카드 key 3개 (과거 · 현재 · 미래 순서)
  device_id   uuid,                                    -- 비로그인 제한용 브라우저 식별자
  created_at  timestamptz not null default now(),
  primary key (user_id, draw_date)
);

create index if not exists tarot_daily_draws_device_idx
  on public.tarot_daily_draws (device_id, draw_date);

alter table public.tarot_daily_draws enable row level security;
revoke all on public.tarot_daily_draws from anon, authenticated;

create or replace function public.tarot_kst_today()
returns date
language sql
stable
as $$
  select (now() at time zone 'Asia/Seoul')::date;
$$;

-- 오늘 상태: { date, isAdmin, cards } — 아직 뽑지 않았으면 cards 는 null
-- 비로그인(익명)은 로그아웃하면 새 계정이 되므로, 같은 기기에서 오늘 뽑은 기록도 함께 확인합니다.
create or replace function public.tarot_today_draw(p_device uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_today date := public.tarot_kst_today();
  v_anon  boolean := coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false);
  v_cards text[];
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if public.tarot_is_admin() then
    return jsonb_build_object('date', v_today, 'isAdmin', true, 'cards', null);
  end if;

  select d.cards into v_cards
    from public.tarot_daily_draws d
   where d.draw_date = v_today
     and (d.user_id = auth.uid() or (v_anon and d.device_id = p_device))
   order by (d.user_id = auth.uid()) desc, d.created_at
   limit 1;

  return jsonb_build_object('date', v_today, 'isAdmin', false, 'cards', to_jsonb(v_cards));
end;
$$;

-- 카드 3장 확정. 오늘 이미 뽑았으면 새 카드는 무시하고 처음 뽑은 카드를 돌려줍니다.
create or replace function public.tarot_draw_today(p_cards text[], p_device uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state jsonb := public.tarot_today_draw(p_device);
begin
  if p_cards is null
     or cardinality(p_cards) <> 3
     or (select count(distinct c) from unnest(p_cards) c where char_length(c) between 1 and 40) <> 3 then
    raise exception 'invalid cards';
  end if;

  if (v_state ->> 'isAdmin')::boolean then
    return v_state || jsonb_build_object('cards', to_jsonb(p_cards));
  end if;
  if jsonb_typeof(v_state -> 'cards') = 'array' then
    return v_state;
  end if;

  insert into public.tarot_daily_draws (user_id, draw_date, cards, device_id)
  values (auth.uid(), (v_state ->> 'date')::date, p_cards, p_device)
  on conflict (user_id, draw_date) do nothing;         -- 탭 두 개에서 동시에 뽑아도 먼저 온 것만

  -- 동시에 들어온 다른 요청이 먼저 저장했을 수 있으므로 저장된 카드를 돌려줌
  return v_state || jsonb_build_object('cards', (
    select to_jsonb(d.cards) from public.tarot_daily_draws d
     where d.user_id = auth.uid() and d.draw_date = (v_state ->> 'date')::date
  ));
end;
$$;

revoke execute on function public.tarot_today_draw(uuid) from public, anon;
revoke execute on function public.tarot_draw_today(text[], uuid) from public, anon;
grant execute on function public.tarot_today_draw(uuid) to authenticated;
grant execute on function public.tarot_draw_today(text[], uuid) to authenticated;

-- 002 의 함수에 '오늘 뽑은 기록'도 넘기는 부분을 추가
--   (비로그인으로 뽑은 뒤 로그인해서 한 번 더 뽑는 것을 막음. 그 계정으로 이미 뽑았다면 계정 기록이 우선)
create or replace function public.tarot_claim_guest_readings(p_guest_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    return;
  end if;
  if not exists (select 1 from auth.users u where u.id = p_guest_id and u.is_anonymous) then
    return;
  end if;

  -- 질문 타로
  update public.tarot_question_readings
     set user_id = auth.uid()
   where user_id = p_guest_id;

  -- 오늘의 타로 (000_tarot_base_schema.sql)
  update public.tarot_readings
     set user_id = auth.uid(), guest_id = null
   where user_id is null and guest_id = p_guest_id::text;

  -- 하루 1회 기록 (복사: 원본은 로그아웃 후 같은 기기 확인에 필요)
  if not public.tarot_is_admin() then
    insert into public.tarot_daily_draws (user_id, draw_date, cards, device_id, created_at)
    select auth.uid(), d.draw_date, d.cards, d.device_id, d.created_at
      from public.tarot_daily_draws d
     where d.user_id = p_guest_id and d.draw_date = public.tarot_kst_today()
    on conflict (user_id, draw_date) do nothing;
  end if;
end;
$$;

/* ───────── 아침 알림 구독 ───────── */

create table if not exists public.tarot_push_subscriptions (
  -- 서버가 이 주소로 요청을 보내므로 브라우저 푸시 서비스 주소만 허용
  endpoint    text primary key check (
    char_length(endpoint) <= 2000
    and endpoint ~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'
  ),
  user_id     uuid not null references auth.users(id) on delete cascade,
  p256dh      text not null check (char_length(p256dh) <= 200),
  auth        text not null check (char_length(auth) <= 100),
  created_at  timestamptz not null default now()
);

create index if not exists tarot_push_subscriptions_user_idx on public.tarot_push_subscriptions (user_id);

alter table public.tarot_push_subscriptions enable row level security;
revoke all on public.tarot_push_subscriptions from anon, authenticated;

-- 이 브라우저의 알림 켜기. 로그인/로그아웃으로 계정이 바뀌면 다시 호출해 주인을 갱신합니다.
create or replace function public.tarot_save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  insert into public.tarot_push_subscriptions (endpoint, user_id, p256dh, auth)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end;
$$;

-- 알림 끄기 (endpoint 는 그 브라우저만 아는 추측 불가능한 주소)
create or replace function public.tarot_delete_push_subscription(p_endpoint text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.tarot_push_subscriptions where endpoint = p_endpoint;
$$;

revoke execute on function public.tarot_save_push_subscription(text, text, text) from public, anon;
revoke execute on function public.tarot_delete_push_subscription(text) from public, anon;
grant execute on function public.tarot_save_push_subscription(text, text, text) to authenticated;
grant execute on function public.tarot_delete_push_subscription(text) to authenticated;

-- 알림 받을 구독 목록 (오늘 이미 뽑은 사람 제외). Edge Function 이 endpoint 순서로 나눠 읽음
create or replace function public.tarot_push_targets(p_after text default '', p_limit int default 500)
returns table (endpoint text, p256dh text, auth text)
language sql
stable
security definer
set search_path = public
as $$
  select s.endpoint, s.p256dh, s.auth
    from public.tarot_push_subscriptions s
   where s.endpoint > p_after
     and not exists (
       select 1 from public.tarot_daily_draws d
        where d.user_id = s.user_id and d.draw_date = public.tarot_kst_today()
     )
   order by s.endpoint
   limit p_limit;
$$;

revoke execute on function public.tarot_push_targets(text, int) from public, anon, authenticated;
grant execute on function public.tarot_push_targets(text, int) to service_role;
grant select, delete on public.tarot_push_subscriptions to service_role;
