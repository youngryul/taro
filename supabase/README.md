# Supabase 설정 가이드

## 1. Supabase 프로젝트 생성

1. [Supabase Dashboard](https://app.supabase.com)에 접속
2. 새 프로젝트 생성
3. 프로젝트 설정에서 Database URL과 anon key 확인

## 2. SQL 실행 (순서대로)

Supabase Dashboard → SQL Editor 에서 아래 파일을 **번호 순서대로** 한 번씩 실행합니다.
모든 테이블·함수 이름에는 다른 서비스와 섞이지 않도록 `tarot_` 접두어가 붙어 있습니다.

| 순서 | 파일 | 내용 |
|---|---|---|
| 1 | `migrations/000_tarot_base_schema.sql` | `tarot_cards`, `tarot_readings` 테이블 + RLS |
| 2 | `migrations/001_insert_tarot_cards.sql` | 카드 78장 데이터 |
| 3 | `migrations/002_tarot_question_readings.sql` | 질문 타로 / 관리자 / 카드 해석 보완 |
| 4 | `migrations/003_tarot_card_combos.sql` | 카드 조합 규칙 |
| 5 | `migrations/004_tarot_reading_outcome.sql` | 결과 피드백 |
| 6 | `migrations/005_tarot_daily_limit_and_push.sql` | 오늘의 타로 하루 1회 제한, 알림 구독 |
| 7 | `migrations/006_tarot_daily_push_cron.sql` | 매일 아침 알림 예약 (8절의 함수 배포 후) |
| 8 | `migrations/007_tarot_usage_stats.sql` | 관리자 화면의 이용 통계 집계 (005 실행 후) |

> 001 은 INSERT 라서 두 번 실행하면 중복 키 오류가 납니다. 다시 넣으려면 파일 위쪽의 `DELETE` 주석을 풀고 실행하세요.

## 3. 소셜 로그인 설정

### Kakao 로그인
1. [Kakao Developers](https://developers.kakao.com)에서 앱 생성
2. Redirect URI 설정: `https://[YOUR_PROJECT_REF].supabase.co/auth/v1/callback`
3. Supabase Dashboard → Authentication → Providers → Kakao
4. Client ID와 Client Secret 입력

### Google 로그인
1. [Google Cloud Console](https://console.cloud.google.com)에서 OAuth 클라이언트 생성
2. Redirect URI 설정: `https://[YOUR_PROJECT_REF].supabase.co/auth/v1/callback`
3. Supabase Dashboard → Authentication → Providers → Google
4. Client ID와 Client Secret 입력

### Apple 로그인 (선택사항)
1. Apple Developer에서 Service ID 생성
2. Redirect URI 설정
3. Supabase Dashboard → Authentication → Providers → Apple 설정

## 4. 환경 변수 설정

프로젝트 루트에 `.env.local` 파일 생성:

```env
REACT_APP_SUPABASE_URL=https://[YOUR_PROJECT_REF].supabase.co
REACT_APP_SUPABASE_ANON_KEY=[YOUR_ANON_KEY]
```

## 5. 데이터베이스 초기화

타로 카드 데이터는 별도의 마이그레이션 스크립트로 관리하거나,
프론트엔드에서 초기 데이터를 삽입하는 API를 호출할 수 있습니다.


## 6. 질문 타로 서버 저장 (브라우저 저장소 미사용)

질문 타로 답변, 피드백, 개발자 모드 검토, 카드 해석 보완은 모두 Supabase 에 저장됩니다.

1. **익명 로그인 켜기**: Dashboard → Authentication → Sign In / Providers → `Allow anonymous sign-ins`
   - 비로그인 방문자도 익명 계정(`auth.uid()`)을 받아 자기 답변을 저장합니다.
   - 소셜 로그인하면 익명 계정의 기록이 로그인 계정으로 옮겨집니다 (`tarot_claim_guest_readings`).
2. **마이그레이션 실행**: 위 2절의 000 → 001 → 002 순서대로 실행
3. **관리자 등록**: 앱에 로그인한 뒤 Dashboard → Authentication → Users 에서 내 계정의 UID 를 복사해 실행합니다.
   ```sql
   insert into public.tarot_admins (user_id) values ('<내 계정 ID>');
   ```
   - 익명 계정은 브라우저 데이터를 지우면 바뀌므로, 소셜 로그인 계정을 관리자로 등록하는 것을 권장합니다.

> 참고: 익명 사용자는 `anon` 이 아니라 `authenticated` 역할로 요청합니다. 000 의 RLS 는 이를 기준으로 작성되어 있습니다.

## 7. OpenAI AI 답변 (Edge Function)

OpenAI 키는 **프론트 `.env` 에 넣지 않습니다** (`REACT_APP_*` 값은 빌드 결과물에 그대로 노출됨).
브라우저 → Supabase Edge Function(`functions/tarot-reading`) → OpenAI 순서로 호출합니다.

```bash
supabase login
supabase link --project-ref <YOUR_PROJECT_REF>
supabase secrets set OPENAI_API_KEY=sk-...
supabase secrets set OPENAI_MODEL=gpt-4o-mini   # 선택, 기본값 gpt-4o-mini
supabase functions deploy tarot-reading
```

그다음 `.env` 에 `REACT_APP_ENABLE_AI_READING=true` 로 바꾸고 앱을 다시 시작합니다.
AI 호출이 실패하면 규칙 엔진 답변이 그대로 보여지고, 성공하면 `tarot_question_readings.ai_result` 에 저장됩니다.

## 8. 오늘의 타로 하루 1회 제한 + 매일 아침 알림

### 하루 1회 제한

SQL Editor 에서 `migrations/005_tarot_daily_limit_and_push.sql` 을 실행합니다 (002 실행 후).
**앱을 배포하기 전에** 실행하세요. 실행 전에는 브라우저에만 기록되어 제한이 약하게 걸립니다.

- 기준은 한국 시간 자정이고, `tarot_admins` 에 등록된 관리자는 제한이 없습니다.
- 비로그인 사용자는 익명 계정 + 브라우저의 기기 ID 로 확인합니다.
  시크릿 창이나 브라우저 데이터 삭제, 다른 기기까지는 막을 수 없습니다.

### 매일 아침 8시 알림 (웹 푸시)

```bash
node scripts/setup-push.js                                  # 키 생성 (한 번만)
supabase secrets set --env-file supabase/.env.push
supabase functions deploy daily-tarot-push --no-verify-jwt
```

그다음 SQL Editor 에서 `migrations/006_tarot_daily_push_cron.sql` 을 실행하고, `.env` 의
`REACT_APP_VAPID_PUBLIC_KEY` 가 포함되도록 앱을 다시 빌드·배포합니다.

- 사용자가 오늘의 타로 결과 화면에서 알림을 켜야 받을 수 있습니다 (브라우저 정책상 자동으로 켤 수 없음).
- 아이폰·아이패드는 iOS 16.4 이상에서 '홈 화면에 추가'한 앱으로 열어야 합니다.
- 그날 이미 카드를 뽑은 사람에게는 보내지 않습니다.
- 지금 바로 시험 발송 (SQL Editor): 006 파일의 `select net.http_post(...)` 부분만 실행하고,
  `select status_code, content from net._http_response order by created desc limit 1;` 로 결과를 확인합니다.
