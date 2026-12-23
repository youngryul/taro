-- ============================================
-- 관리자 화면의 '이용 통계' 집계
--   - 개인별 기록이나 질문 원문 없이 합계만 돌려주며, 관리자(tarot_admins)만 호출할 수 있습니다.
--   - 관리자 본인의 이용은 모든 집계에서 뺍니다.
--   - 날짜·시간은 한국 시간(Asia/Seoul) 기준입니다.
-- 실행: Dashboard → SQL Editor 에 붙여 넣고 실행 (005 실행 후)
-- ============================================

create or replace function public.tarot_usage_stats(p_days int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_today date := public.tarot_kst_today();
  v_from  date;
  v_stats jsonb;
begin
  if not public.tarot_is_admin() then
    raise exception 'admin only';
  end if;
  if p_days is null or p_days not between 7 and 90 then
    raise exception 'invalid period';
  end if;
  v_from := v_today - (p_days - 1);

  with people as (
    select u.id, coalesce(u.is_anonymous, false) as guest
      from auth.users u
     where not exists (select 1 from public.tarot_admins a where a.user_id = u.id)
  ),
  -- 비로그인으로 뽑고 로그인하면 기록이 계정으로 복사됨(005) → 원본은 세지 않음
  member_draws as (
    select d.draw_date, d.created_at, d.cards, d.device_id
      from public.tarot_daily_draws d
      join auth.users m on m.id = d.user_id and not coalesce(m.is_anonymous, false)
  ),
  draws as (
    select d.user_id, d.draw_date as day, d.created_at, p.guest
      from public.tarot_daily_draws d
      join people p on p.id = d.user_id
     where d.draw_date <= v_today
       and not exists (
         select 1 from member_draws c
          where p.guest
            and c.draw_date = d.draw_date
            and c.created_at = d.created_at
            and c.cards = d.cards
            and c.device_id is not distinct from d.device_id
       )
  ),
  asks as (
    select q.user_id, (q.created_at at time zone 'Asia/Seoul')::date as day, q.created_at, p.guest,
           q.category, q.user_feedback, q.outcome
      from public.tarot_question_readings q
      join people p on p.id = q.user_id
  ),
  -- 하루 1회 제한 전에는 히스토리에 저장한 기록만 남아 있어 함께 셈 (같은 사람·같은 날은 union 으로 하나)
  today_use as (
    select user_id, day, guest from draws
    union
    select r.user_id, (r.created_at at time zone 'Asia/Seoul')::date, p.guest
      from public.tarot_readings r
      join people p on p.id = r.user_id
     where r.question_type = 'today'
  ),
  active as (
    select user_id, day, guest from today_use where day <= v_today
    union
    select user_id, day, guest from asks where day <= v_today
  ),
  period as (
    select * from (
      select a.*, lead(day) over (partition by user_id order by day) as next_visit from active a
    ) v where day between v_from and v_today
  ),
  daily_users as (
    select day, count(*) filter (where not guest) as member, count(*) filter (where guest) as guest
      from period group by day
  ),
  daily_today as (select day, count(*) as n from today_use group by day),
  daily_ask as (select day, count(*) as n from asks group by day)
  select jsonb_build_object(
    'from', v_from,
    'to', v_today,
    'users', (select jsonb_build_object(
        'member', count(distinct user_id) filter (where not guest),
        'guest', count(distinct user_id) filter (where guest)) from period),
    'daily', (select jsonb_agg(jsonb_build_object(
        'date', d.day,
        'member', coalesce(u.member, 0),
        'guest', coalesce(u.guest, 0),
        'today', coalesce(t.n, 0),
        'ask', coalesce(a.n, 0)) order by d.day)
      from (select v_from + i as day from generate_series(0, p_days - 1) i) d
      left join daily_users u on u.day = d.day
      left join daily_today t on t.day = d.day
      left join daily_ask a on a.day = d.day),
    -- 재방문은 결과가 확정된 날만 계산 (오늘은 아직 끝나지 않았으므로 제외)
    'revisit', (select jsonb_build_object(
        'nextDay', jsonb_build_object(
          'n', count(*) filter (where next_visit = day + 1 and day <= v_today - 2),
          'of', count(*) filter (where day <= v_today - 2)),
        'week', jsonb_build_object(
          'n', count(*) filter (where next_visit <= day + 7 and day <= v_today - 8),
          'of', count(*) filter (where day <= v_today - 8))) from period),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', category, 'n', n, 'prev', prev) order by n desc, category), '[]'::jsonb)
      from (select category,
                   count(*) filter (where day >= v_from) as n,
                   count(*) filter (where day < v_from) as prev
              from asks
             where day between v_from - p_days and v_today
             group by category) c),
    'satisfaction', (select jsonb_build_object(
        'answers', count(*),
        'responded', count(*) filter (where user_feedback is not null or outcome is not null),
        'up', count(*) filter (where user_feedback = 'up'),
        'down', count(*) filter (where user_feedback = 'down'),
        'hit', count(*) filter (where outcome = 'hit'),
        'partial', count(*) filter (where outcome = 'partial'),
        'miss', count(*) filter (where outcome = 'miss'))
      from asks where day between v_from and v_today),
    'hours', (select jsonb_agg(coalesce(e.n, 0) order by h)
      from generate_series(0, 23) h
      left join (
        select extract(hour from created_at at time zone 'Asia/Seoul')::int as hour, count(*) as n
          from (select created_at, day from draws union all select created_at, day from asks) x
         where day between v_from and v_today
         group by 1) e on e.hour = h),
    'pushSubscribers', (select count(distinct s.user_id)
      from public.tarot_push_subscriptions s join people p on p.id = s.user_id)
  ) into v_stats;

  return v_stats;
end;
$$;

revoke execute on function public.tarot_usage_stats(int) from public, anon;
grant execute on function public.tarot_usage_stats(int) to authenticated;  -- 함수 안에서 관리자인지 확인
