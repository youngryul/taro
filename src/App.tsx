import React, { useEffect, useState } from 'react';
import './styles/global.css';
import { Navigation, Section } from './components/Navigation/Navigation';
import { TodayFortune } from './components/TodayFortune/TodayFortune';
import { AskTarot } from './components/AskTarot/AskTarot';
import { HealingMessage } from './components/HealingMessage/HealingMessage';
import { TarotAdvice } from './components/TarotAdvice/TarotAdvice';
import { DevMode } from './components/DevMode/DevMode';
import { isAdminStore, loadCombos, loadIsAdmin, loadOverrides, resetUserData, useStore } from './services/storage';
import { useAuth } from './contexts/AuthContext';
import { TarotHistory } from './components/TarotHistory/TarotHistory';
import { supabase } from './lib/supabase';
import './App.css';

/**
 * 타로 앱 메인 컴포넌트
 * 메뉴바를 통해 각 섹션을 독립적으로 표시합니다.
 */
const App: React.FC = () => {
  const isAdmin = useStore(isAdminStore);
  const { uid } = useAuth();
  const [currentSection, setCurrentSection] = useState<Section>('fortune');

  // 계정(익명 포함)이 정해지면 서버에서 카드 해석 보완·관리자 여부를 불러옴
  useEffect(() => {
    resetUserData();
    if (!uid) return;
    loadOverrides();
    loadCombos();
    loadIsAdmin(uid);
  }, [uid]);

  // 관리자가 아니게 되면(로그아웃·계정 전환) 개발자 화면에서 빠져나옴
  useEffect(() => {
    if (!isAdmin && currentSection === 'dev') setCurrentSection('fortune');
  }, [isAdmin, currentSection]);

  // OAuth 콜백 처리
  useEffect(() => {
    const handleAuthCallback = async () => {
      // URL 해시에서 세션 정보 확인
      const hashParams = new URLSearchParams(window.location.hash.substring(1));
      const accessToken = hashParams.get('access_token');
      const refreshToken = hashParams.get('refresh_token');

      if (accessToken && refreshToken) {
        // 세션 설정
        const { data, error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });

        if (!error && data.session) {
          // URL 정리
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      }
    };

    handleAuthCallback();
  }, []);

  const renderSection = () => {
    switch (currentSection) {
      case 'fortune':
        return <TodayFortune />;
      case 'ask':
        return <AskTarot />;
      case 'healing':
        return <HealingMessage />;
      case 'advice':
        return <TarotAdvice />;
      case 'history':
        return <TarotHistory />;
      case 'dev':
        return isAdmin ? <DevMode /> : <TodayFortune />;
      default:
        return <TodayFortune />;
    }
  };

  return (
    <div className="app">
      <Navigation
        currentSection={currentSection}
        onSectionChange={setCurrentSection}
        showDev={isAdmin}
      />
      <div className="app__container">
        {renderSection()}
      </div>
    </div>
  );
};

export default App;
