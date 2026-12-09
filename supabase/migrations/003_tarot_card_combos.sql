-- ============================================
-- 카드 조합 규칙 (두 카드가 함께 나올 때의 해석)
--   - 문서 기본 규칙(죽음+황제, 악마+연인들)은 앱 코드(src/data/combinations.ts)에 있고,
--     이 테이블은 개발자 모드에서 추가·수정·비활성화한 규칙만 저장합니다.
--   - pair_key 는 정렬된 두 카드 키를 '+' 로 이은 값 (예: m13+m4)
-- 실행: Dashboard → SQL Editor 에 붙여 넣고 실행 (002 실행 후)
-- ============================================

create table if not exists public.tarot_card_combos (
  pair_key    text primary key,
  card_a      text not null,
  card_b      text not null,
  meaning     text not null default '' check (char_length(meaning) <= 2000),
  disabled    boolean not null default false,             -- 문서 규칙 끄기
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid() references auth.users(id) on delete set null,
  check (card_a < card_b),
  check (pair_key = card_a || '+' || card_b)
);

alter table public.tarot_card_combos enable row level security;

drop policy if exists "tarot_card_combos select all" on public.tarot_card_combos;
create policy "tarot_card_combos select all" on public.tarot_card_combos
  for select to anon, authenticated
  using (true);

drop policy if exists "tarot_card_combos write admin" on public.tarot_card_combos;
create policy "tarot_card_combos write admin" on public.tarot_card_combos
  for all to authenticated
  using (public.tarot_is_admin())
  with check (public.tarot_is_admin());
