// Supabase Edge Function: 매일 아침 오늘의 타로 알림 발송 (웹 푸시)
//
// pg_cron(006 마이그레이션)이 매일 한국 시간 08:00 에 호출합니다.
// 오늘 이미 카드를 뽑은 사람에게는 보내지 않고, 해지된 구독은 지웁니다.
//
// 배포 (로그인 토큰 대신 x-cron-secret 으로 확인하므로 --no-verify-jwt 필요):
//   node scripts/setup-push.js
//   supabase secrets set --env-file supabase/.env.push
//   supabase functions deploy daily-tarot-push --no-verify-jwt

import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const PAGE = 500;
const CONCURRENCY = 50;
const TTL_SECONDS = 12 * 60 * 60; // 꺼져 있던 휴대폰도 그날 저녁까지는 받음

const MESSAGE = JSON.stringify({
  title: '오늘의 타로가 도착했어요 🔮',
  body: '카드 세 장으로 오늘 하루를 살짝 들여다볼까요?',
});

interface Target {
  endpoint: string;
  p256dh: string;
  auth: string;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method not allowed' });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  const secret = req.headers.get('x-cron-secret');
  if (!secret) return json(401, { error: 'unauthorized' });
  const { data: allowed, error: secretError } = await admin.rpc('tarot_check_cron_secret', { p_secret: secret });
  if (secretError) console.error('secret check', secretError.message);
  if (allowed !== true) return json(401, { error: 'unauthorized' });

  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY');
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY');
  const subject = Deno.env.get('VAPID_SUBJECT');
  if (!publicKey || !privateKey || !subject) return json(500, { error: 'VAPID 키가 설정되지 않았습니다.' });
  const options = { vapidDetails: { subject, publicKey, privateKey }, TTL: TTL_SECONDS, timeout: 10_000 };

  let sent = 0;
  let failed = 0;
  const expired: string[] = [];

  const send = async (t: Target) => {
    try {
      await webpush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, MESSAGE, options);
      sent += 1;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) expired.push(t.endpoint); // 사용자가 알림을 껐거나 브라우저를 지움
      else {
        failed += 1;
        console.warn('push failed', status ?? err);
      }
    }
  };

  let after = '';
  for (;;) {
    const { data, error } = await admin.rpc('tarot_push_targets', { p_after: after, p_limit: PAGE });
    if (error) {
      console.error('targets', error.message);
      return json(500, { error: '구독 목록을 읽지 못했습니다.', sent, failed });
    }
    const targets = data as Target[];
    for (let i = 0; i < targets.length; i += CONCURRENCY) {
      await Promise.all(targets.slice(i, i + CONCURRENCY).map(send));
    }
    if (targets.length < PAGE) break;
    after = targets[targets.length - 1].endpoint;
  }

  for (const endpoint of expired) {
    const { error } = await admin.from('tarot_push_subscriptions').delete().eq('endpoint', endpoint);
    if (error) console.warn('cleanup', error.message);
  }

  return json(200, { sent, failed, removed: expired.length });
});
