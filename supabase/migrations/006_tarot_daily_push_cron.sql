-- ============================================
-- 매일 아침 8시(한국 시간)에 Edge Function 'daily-tarot-push' 호출
--
-- 먼저 할 일: 005 실행 + daily-tarot-push 배포 (supabase/README.md 8절)
-- 실행: Dashboard → SQL Editor 에 붙여 넣고 실행 (여러 번 실행해도 안전)
--
-- 시간을 바꾸려면 아래 cron 식만 고쳐 다시 실행하세요. pg_cron 은 UTC 기준입니다 (한국 시간 - 9시간).
-- 멈추려면: select cron.unschedule('tarot-daily-push');
-- ============================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- cron 만 함수를 부를 수 있게 하는 비밀값. DB 안에서 만들어 Vault 에 보관합니다.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'tarot_cron_secret') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'tarot_cron_secret'
    );
  end if;
end;
$$;

-- Edge Function 이 받은 비밀값을 확인할 때 사용 (service_role 전용)
create or replace function public.tarot_check_cron_secret(p_secret text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from vault.decrypted_secrets
     where name = 'tarot_cron_secret' and decrypted_secret = p_secret
  );
$$;

revoke execute on function public.tarot_check_cron_secret(text) from public, anon, authenticated;
grant execute on function public.tarot_check_cron_secret(text) to service_role;

-- 같은 이름으로 다시 등록하면 기존 일정이 교체됩니다
select cron.schedule(
  'tarot-daily-push',
  '0 23 * * *',  -- UTC 23:00 = 한국 시간 08:00
  $$
  select net.http_post(
    url     := 'https://luiepaohqbbzldslcdrd.supabase.co/functions/v1/daily-tarot-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'tarot_cron_secret')
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);
