/* 아침 알림(웹 푸시) 전용 서비스 워커. 화면·파일 캐시는 하지 않습니다. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    // 형식이 다르면 아래 기본 문구 사용
  }
  event.waitUntil(
    self.registration.showNotification(message.title || '오늘의 타로가 도착했어요 🔮', {
      body: message.body || '카드 세 장으로 오늘 하루를 살짝 들여다볼까요?',
      icon: '/icon-192.png',
      tag: 'daily-tarot', // 알림이 쌓이지 않고 하나로 교체됨
      lang: 'ko',
    })
  );
});

// 이미 열린 탭이 있으면 그 탭으로, 없으면 새로 열기
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((tabs) =>
      tabs.length ? tabs[0].focus() : self.clients.openWindow('/')
    )
  );
});
