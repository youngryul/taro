import React, { useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import './LoginModal.css';

interface LoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  message?: string;
}

type EmailMode = 'login' | 'signup';

/** Supabase 인증 오류 메시지를 사용자용 한국어로 */
const translateAuthError = (message: string): string => {
  const m = message.toLowerCase();
  if (m.includes('invalid login credentials')) return '이메일 또는 비밀번호가 맞지 않아요.';
  if (m.includes('email not confirmed')) return '메일 인증을 먼저 완료해 주세요.';
  if (m.includes('already registered') || m.includes('already been registered'))
    return '이미 가입된 이메일이에요. 로그인해 주세요.';
  if (m.includes('password should be at least')) return '비밀번호는 6자 이상이어야 해요.';
  if (m.includes('invalid') && m.includes('email')) return '이메일 형식을 확인해 주세요.';
  if (m.includes('rate limit') || m.includes('too many')) return '잠시 후 다시 시도해 주세요.';
  return '로그인에 실패했어요. 다시 시도해 주세요.';
};

export const LoginModal: React.FC<LoginModalProps> = ({
  isOpen,
  onClose,
  message = '이 타로를 당신의 이야기로 남길까요?',
}) => {
  const { signInWithKakao, signInWithGoogle, signInWithEmail, signUpWithEmail } = useAuth();
  const [mode, setMode] = useState<EmailMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [pending, setPending] = useState(false);

  if (!isOpen) return null;

  const handleSocialLogin = async (provider: 'kakao' | 'google') => {
    try {
      switch (provider) {
        case 'kakao':
          await signInWithKakao();
          break;
        case 'google':
          await signInWithGoogle();
          break;
      }
    } catch (error) {
      console.error(`${provider} 로그인 오류:`, error);
      alert('로그인에 실패했습니다. 다시 시도해주세요.');
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    setError('');
    setInfo('');
    setPending(true);
    try {
      if (mode === 'signup') {
        const { needsConfirmation } = await signUpWithEmail(email, password);
        if (needsConfirmation) {
          setInfo('가입 확인 메일을 보냈어요. 메일함에서 링크를 눌러 주세요.');
          return;
        }
      } else {
        await signInWithEmail(email, password);
      }
      setPassword('');
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // 이미 가입된 이메일이면 로그인 모드로 전환 (입력한 이메일은 유지)
      if (mode === 'signup' && /already (been )?registered/i.test(message)) {
        setMode('login');
        setPassword('');
      }
      setError(translateAuthError(message));
    } finally {
      setPending(false);
    }
  };

  const toggleMode = () => {
    setMode((m) => (m === 'login' ? 'signup' : 'login'));
    setError('');
    setInfo('');
  };

  return (
    <div className="login-modal-overlay" onClick={onClose}>
      <div className="login-modal" onClick={(e) => e.stopPropagation()}>
        <button className="login-modal__close" onClick={onClose}>
          ✕
        </button>

        <div className="login-modal__content">
          <h2 className="login-modal__title">로그인이 필요해요</h2>
          <p className="login-modal__message">{message}</p>

          <div className="login-modal__buttons">
            <button
              className="login-modal__button login-modal__button--kakao"
              onClick={() => handleSocialLogin('kakao')}
            >
              <span className="login-modal__icon">💬</span>
              카카오로 시작하기
            </button>

            <button
              className="login-modal__button login-modal__button--google"
              onClick={() => handleSocialLogin('google')}
            >
              <span className="login-modal__icon">🔍</span>
              Google로 시작하기
            </button>
          </div>

          <div className="login-modal__divider">
            <span>또는 이메일로</span>
          </div>

          <form className="login-modal__form" onSubmit={handleEmailSubmit}>
            <input
              className="login-modal__input"
              type="email"
              placeholder="이메일"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <input
              className="login-modal__input"
              type="password"
              placeholder={mode === 'signup' ? '비밀번호 (6자 이상)' : '비밀번호'}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            {error && <p className="login-modal__error">{error}</p>}
            {info && <p className="login-modal__info">{info}</p>}
            <button
              type="submit"
              className="login-modal__button login-modal__button--email"
              disabled={pending}
            >
              {pending ? '잠시만요…' : mode === 'login' ? '로그인' : '회원가입'}
            </button>
          </form>

          <button type="button" className="login-modal__switch" onClick={toggleMode}>
            {mode === 'login' ? '계정이 없으신가요? 회원가입' : '이미 계정이 있으신가요? 로그인'}
          </button>

          <p className="login-modal__footer">
            로그인하면 타로 히스토리와 개인화된 해석을 받을 수 있어요
          </p>
        </div>
      </div>
    </div>
  );
};
