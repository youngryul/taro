-- ============================================
-- 질문 타로 '결과 피드백' (시간이 지난 뒤 답변이 맞았는지)
--   - outcome      : hit(맞았어요) / partial(일부 맞았어요) / miss(틀렸어요)
--   - outcome_note : 실제로 어떻게 됐는지 사용자가 남긴 메모
--   - outcome_at   : 피드백을 남긴 시각
-- user_feedback(👍/👎, 답변 직후 '도움이 됐나') 과는 별개입니다.
--
-- 이 피드백은 Edge Function(tarot-reading)이 service role 로 읽어 AI 프롬프트에 반영합니다.
--   (다른 사용자의 질문·메모는 브라우저로 내려가지 않음 — RLS 는 그대로)
-- 실행: Dashboard → SQL Editor 에 붙여 넣고 실행 (002 실행 후)
-- ============================================

alter table public.tarot_question_readings
  add column if not exists outcome      text check (outcome in ('hit', 'partial', 'miss')),
  add column if not exists outcome_note text check (char_length(outcome_note) <= 500),
  add column if not exists outcome_at   timestamptz;

-- 프롬프트에 넣을 피드백을 카테고리별로 빠르게 찾기 위한 인덱스
create index if not exists tarot_question_readings_outcome_idx
  on public.tarot_question_readings (category, outcome_at desc)
  where outcome is not null;

-- 본인 답변의 결과 피드백 저장 (p_outcome 이 null 이면 지움)
create or replace function public.tarot_set_reading_outcome(p_id text, p_outcome text, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_outcome is not null and p_outcome not in ('hit', 'partial', 'miss') then
    raise exception 'invalid outcome';
  end if;
  update public.tarot_question_readings
     set outcome      = p_outcome,
         outcome_note = case when p_outcome is null then null else nullif(left(trim(coalesce(p_note, '')), 500), '') end,
         outcome_at   = case when p_outcome is null then null else now() end
   where id = p_id and user_id = auth.uid();
end;
$$;

revoke execute on function public.tarot_set_reading_outcome(text, text, text) from public;
grant execute on function public.tarot_set_reading_outcome(text, text, text) to authenticated;
