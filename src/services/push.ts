/**
 * 매일 아침 오늘의 타로 알림 (웹 푸시).
 * 브라우저가 구독 주소를 만들고 → 서버에 저장 → Edge Function(daily-tarot-push)이 매일 아침 발송합니다.
 */
import { supabase } from '../lib/supabase';

const VAPID_PUBLIC_KEY = process.env.REACT_APP_VAPID_PUBLIC_KEY || '';

export type AlarmStatus =
  /** 이 브라우저는 알림을 지원하지 않음 (또는 서버 키 미설정) */
  | 'unsupported'
  /** 아이폰·아이패드: 홈 화면에 추가해야 알림을 쓸 수 있음 */
  | 'needs-install'
  /** 사용자가 브라우저 설정에서 알림을 차단함 */
  | 'blocked'
  | 'off'
  | 'on';

const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const isSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const keyBytes = (base64Url: string): Uint8Array => {
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(window.atob(base64), (c) => c.charCodeAt(0));
};

const currentSubscription = async (): Promise<PushSubscription | null> => {
  const registration = await navigator.serviceWorker.getRegistration('/');
  return registration ? registration.pushManager.getSubscription() : null;
};

const saveToServer = async (subscription: PushSubscription) => {
  const { endpoint, keys } = subscription.toJSON();
  const { error } = await supabase.rpc('tarot_save_push_subscription', {
    p_endpoint: endpoint,
    p_p256dh: keys?.p256dh,
    p_auth: keys?.auth,
  });
  if (error) throw error;
};

/** 현재 상태 확인. 켜져 있으면 지금 계정으로 서버 구독을 갱신 (로그인/로그아웃으로 계정이 바뀐 경우) */
export async function loadAlarmStatus(): Promise<AlarmStatus> {
  if (!VAPID_PUBLIC_KEY) return 'unsupported';
  if (!isSupported()) return isIos() ? 'needs-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const subscription = await currentSubscription();
  if (!subscription || Notification.permission !== 'granted') return 'off';
  await saveToServer(subscription);
  return 'on';
}

/** 알림 켜기 — 권한 창이 뜨므로 반드시 사용자가 누른 버튼에서 호출 */
export async function enableAlarm(): Promise<AlarmStatus> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';

  await navigator.serviceWorker.register('/sw.js');
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(VAPID_PUBLIC_KEY),
  });
  try {
    await saveToServer(subscription);
  } catch (error) {
    // 서버에 없으면 알림이 오지 않으므로 켜진 것처럼 보이지 않게 되돌림
    await subscription.unsubscribe();
    throw error;
  }
  return 'on';
}

export async function disableAlarm(): Promise<AlarmStatus> {
  const subscription = await currentSubscription();
  if (subscription) {
    const { endpoint } = subscription;
    await subscription.unsubscribe();
    // 실패해도 구독이 이미 해지되어 알림은 오지 않고, 다음 발송 때 서버에서 정리됨
    const { error } = await supabase.rpc('tarot_delete_push_subscription', { p_endpoint: endpoint });
    if (error) console.warn('[supabase] 알림 구독 삭제 실패:', error.message);
  }
  return 'off';
}
