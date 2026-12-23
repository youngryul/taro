import React, { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { AlarmStatus, disableAlarm, enableAlarm, loadAlarmStatus } from '../../services/push';

/** 매일 아침 8시 오늘의 타로 알림 켜기/끄기 (비로그인도 가능) */
export const MorningAlarm: React.FC = () => {
  const { uid } = useAuth();
  const [status, setStatus] = useState<AlarmStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    loadAlarmStatus()
      .catch((error): AlarmStatus => {
        console.warn('알림 상태 확인 실패:', error);
        return 'off';
      })
      .then((next) => !cancelled && setStatus(next));
    return () => {
      cancelled = true;
    };
  }, [uid]);

  const toggle = async () => {
    setBusy(true);
    setFailed(false);
    try {
      setStatus(status === 'on' ? await disableAlarm() : await enableAlarm());
    } catch (error) {
      console.error('알림 설정 오류:', error);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  if (!status || status === 'unsupported') return null;

  if (status === 'needs-install' || status === 'blocked') {
    return (
      <p className="today-fortune__limit-note">
        {status === 'blocked'
          ? '🔕 알림이 차단되어 있어요. 브라우저 설정에서 허용하면 아침 알림을 받을 수 있어요.'
          : '🔔 공유 버튼에서 ‘홈 화면에 추가’한 뒤 열면 아침 알림을 받을 수 있어요.'}
      </p>
    );
  }

  return (
    <div className="today-fortune__alarm">
      <button
        className="today-fortune__reset-button"
        onClick={toggle}
        disabled={busy}
        aria-pressed={status === 'on'}
        type="button"
      >
        {status === 'on' ? '🔔 아침 8시 알림 켜짐 (끄기)' : '🔔 매일 아침 8시에 알림 받기'}
      </button>
      {failed && (
        <p className="today-fortune__limit-note" role="alert">
          알림을 설정하지 못했어요. 잠시 후 다시 시도해 주세요.
        </p>
      )}
    </div>
  );
};
