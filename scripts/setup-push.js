/**
 * 아침 알림(웹 푸시)용 VAPID 키 만들기 — 처음 한 번만 실행
 *
 *   node scripts/setup-push.js
 *
 * - 공개 키 → .env 의 REACT_APP_VAPID_PUBLIC_KEY (브라우저에 노출돼도 되는 값)
 * - 비밀 키 → supabase/.env.push (git 에 올리지 않음)
 * 키를 바꾸면 기존 구독이 모두 무효가 되므로 이미 있으면 다시 만들지 않습니다.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const appEnv = path.join(root, '.env');
const pushEnv = path.join(root, 'supabase', '.env.push');
const SUBJECT = 'https://taro-red.vercel.app'; // 푸시 서비스가 문제 발생 시 확인하는 발송자 주소

if (fs.existsSync(pushEnv)) {
  console.log('이미 supabase/.env.push 가 있어 키를 새로 만들지 않았습니다.');
  process.exit(0);
}

const env = fs.existsSync(appEnv) ? fs.readFileSync(appEnv, 'utf8') : '';
if (/^REACT_APP_VAPID_PUBLIC_KEY=\S/m.test(env)) {
  console.error('.env 에 이미 공개 키가 있는데 supabase/.env.push 가 없습니다. 새로 만들려면 .env 의 REACT_APP_VAPID_PUBLIC_KEY 줄을 지우고 다시 실행하세요.');
  process.exit(1);
}

const ecdh = crypto.createECDH('prime256v1');
ecdh.generateKeys();
const publicKey = ecdh.getPublicKey().toString('base64url');
const privateKey = Buffer.concat([Buffer.alloc(32), ecdh.getPrivateKey()]).subarray(-32).toString('base64url');

fs.writeFileSync(
  pushEnv,
  `VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}\nVAPID_SUBJECT=${SUBJECT}\n`
);
const cleaned = env.replace(/^REACT_APP_VAPID_PUBLIC_KEY=.*(\r?\n|$)/m, '');
const gap = cleaned && !cleaned.endsWith('\n') ? '\n' : '';
fs.writeFileSync(appEnv, `${cleaned}${gap}REACT_APP_VAPID_PUBLIC_KEY=${publicKey}\n`);

console.log('완료: .env (공개 키), supabase/.env.push (비밀 키)');
