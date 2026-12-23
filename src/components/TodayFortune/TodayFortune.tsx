import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import './TodayFortune.css';
import { TarotCard as TarotCardComponent } from '../TarotCard/TarotCard';
import { LoginModal } from '../Auth/LoginModal';
import { useAuth } from '../../contexts/AuthContext';
import { 
  ACTIVE_TAROT_CARDS, 
  SELECTED_CARDS_COUNT, 
  shuffleCards,
  TarotCard as TarotCardType 
} from '../../constants/tarotCards';
import { calculateCirclePositions, SpiralPosition } from '../../utils/spiralLayout';
import { hasSavedTodayTarot, saveTodayTarot } from '../../services/tarotService';
import { drawToday, kstToday, loadTodayDraw } from '../../services/dailyDraw';
import { ENGINE_VERSION, generateReading } from '../../services/readingEngine';
import { combosStore, isAdminStore, overridesStore, Reading, useStore } from '../../services/storage';
import { resolveCombos } from '../../data/combinations';
import { ReadingBody } from '../AskTarot/AskTarot';
import { MorningAlarm } from './MorningAlarm';

/** 오늘의 타로 3장의 자리 (질문 타로의 '과거 · 현재 · 미래' 스프레드와 같음) */
const TODAY_POSITIONS = ['과거', '현재', '미래'];

/**
 * 애니메이션 단계 타입
 */
type Phase = 'checking' | 'initial' | 'spreading' | 'ready' | 'selecting' | 'result';

/**
 * 오늘의 운세 화면 컴포넌트
 * 74장의 타로카드를 나선형으로 펼치고 사용자가 직접 3장을 선택합니다.
 * 관리자를 제외하고 하루(한국 시간)에 한 번만 뽑을 수 있고, 다시 들어오면 오늘 뽑은 카드를 보여 줍니다.
 */
export const TodayFortune: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const { user, uid, isAuthenticated, loading: authLoading } = useAuth();
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  
  const [phase, setPhase] = useState<Phase>('checking');
  const [drawAdmin, setDrawAdmin] = useState(false);
  const isAdmin = useStore(isAdminStore) || drawAdmin;
  const overrides = useStore(overridesStore);
  const combos = useStore(combosStore);
  /** 화면에 보이는 뽑기의 날짜 (자정이 지났는지 확인용) */
  const drawDate = useRef(kstToday());
  /** 계정·날짜가 바뀌면 증가 → 그 전에 보낸 요청의 응답은 버림 */
  const requestId = useRef(0);
  const [shuffledCards, setShuffledCards] = useState<TarotCardType[]>([]);
  const [cardPositions, setCardPositions] = useState<SpiralPosition[]>([]);
  const [selectedCards, setSelectedCards] = useState<TarotCardType[]>([]);
  const [flippedCardIds, setFlippedCardIds] = useState<number[]>([]);

  // 3장을 고르면 질문 타로와 같은 엔진으로 '오늘의 흐름' 풀이를 만듦
  const todayReading = useMemo<Reading | null>(() => {
    if (phase !== 'result' || selectedCards.length !== SELECTED_CARDS_COUNT) return null;
    const cards = selectedCards.map((c, i) => ({ key: c.key, position: TODAY_POSITIONS[i] }));
    return {
      id: 'today-preview',
      createdAt: Date.now(),
      question: '오늘의 타로',
      category: 'general',
      spread: 'time',
      cards,
      result: generateReading({
        question: '오늘의 타로',
        category: 'general',
        spread: 'time',
        cards,
        overrides,
        combos: resolveCombos(combos),
      }),
      engineVersion: ENGINE_VERSION,
      review: { status: 'new' },
    };
  }, [phase, selectedCards, overrides, combos]);

  const resetDeck = useCallback(() => {
    setPhase('initial');
    setSelectedCards([]);
    setFlippedCardIds([]);
    setCardPositions([]);
    setIsSaved(false);
  }, []);

  // 오늘 이미 뽑았으면 그 카드로 결과를, 아니면 새 덱을 보여 줌
  const userId = user?.id;
  const checkToday = useCallback(async () => {
    const request = ++requestId.current;
    setPhase('checking');
    const draw = await loadTodayDraw();
    const cards = (draw.cards ?? []).flatMap((key) => ACTIVE_TAROT_CARDS.find((c) => c.key === key) ?? []);
    const drawn = cards.length === SELECTED_CARDS_COUNT;
    const saved = drawn && userId ? await hasSavedTodayTarot(userId, draw.date) : false;
    if (request !== requestId.current) return;

    drawDate.current = draw.date;
    setDrawAdmin(draw.isAdmin);
    if (drawn) {
      setSelectedCards(cards);
      setIsSaved(saved);
      setPhase('result');
    } else {
      resetDeck();
    }
  }, [userId, resetDeck]);

  useEffect(() => {
    if (!authLoading) checkToday();
    return () => {
      requestId.current += 1;
    };
  }, [authLoading, uid, checkToday]);

  // 어제 열어 둔 탭으로 돌아오면(아침 알림을 눌렀을 때 포함) 새 하루로 다시 시작
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !authLoading && drawDate.current !== kstToday()) checkToday();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [authLoading, checkToday]);

  // 초기 셔플 및 펼치기
  useEffect(() => {
    if (phase === 'initial') {
      // 74장 중 랜덤으로 30장 선택 (모든 카드가 보이도록)
      const shuffled = shuffleCards(ACTIVE_TAROT_CARDS);
      const selectedDeck = shuffled.slice(0, 30);
      setShuffledCards(selectedDeck);
      
      // 약간의 지연 후 펼치기 시작
      const timer = setTimeout(() => {
        setPhase('spreading');
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [phase]);

  // 카드 펼치기 애니메이션
  useEffect(() => {
    if (phase === 'spreading' && containerRef.current) {
      const container = containerRef.current;
      const width = container.clientWidth;
      const height = container.clientHeight;
      
      // 원형 위치 계산
      const positions = calculateCirclePositions(
        shuffledCards.length, 
        width, 
        height
      );
      setCardPositions(positions);
      
      // 펼치기 애니메이션 완료 후 선택 가능 상태로
      const timer = setTimeout(() => {
        setPhase('ready');
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [phase, shuffledCards.length]);

  // 3장이 모이면 오늘의 카드로 확정. 다른 탭·기기에서 먼저 뽑았다면 그 카드가 돌아옴
  const confirmDraw = async (cards: TarotCardType[]) => {
    const request = requestId.current;
    const flipped = new Promise((resolve) => setTimeout(resolve, 800)); // 마지막 카드가 뒤집히는 시간
    if (!isAdmin) {
      const draw = await drawToday(cards.map((c) => c.key));
      if (request !== requestId.current) return;
      drawDate.current = draw.date;
      if (draw.cards && draw.cards.some((key, i) => key !== cards[i].key)) {
        checkToday();
        return;
      }
    }
    await flipped;
    if (request === requestId.current) setPhase('result');
  };

  // 카드 선택 핸들러
  const handleCardClick = (card: TarotCardType) => {
    if (phase !== 'ready' && phase !== 'selecting') return;
    
    // 이미 선택된 카드인 경우 선택 해제 (관리자만: 앞면을 보고 되돌릴 수 있으면 하루 1회 제한이 의미 없음)
    if (selectedCards.find(c => c.id === card.id)) {
      if (!isAdmin || selectedCards.length >= SELECTED_CARDS_COUNT) return;
      setSelectedCards(selectedCards.filter(c => c.id !== card.id));
      setFlippedCardIds(flippedCardIds.filter(id => id !== card.id));
      if (phase === 'selecting' && selectedCards.length === 1) {
        setPhase('ready');
      }
      return;
    }
    
    // 최대 선택 개수 체크
    if (selectedCards.length >= SELECTED_CARDS_COUNT) return;
    
    setPhase('selecting');
    setSelectedCards([...selectedCards, card]);
    setFlippedCardIds([...flippedCardIds, card.id]);
    
    // 3장 선택 완료 시
    if (selectedCards.length + 1 === SELECTED_CARDS_COUNT) {
      confirmDraw([...selectedCards, card]);
    }
  };

  // 타로 결과 저장
  const handleSave = async () => {
    if (!isAuthenticated) {
      setShowLoginModal(true);
      return;
    }

    if (selectedCards.length !== SELECTED_CARDS_COUNT || !user?.id || isSaved) {
      return;
    }

    try {
      setIsSaving(true);
      // 사용자가 처음 고른 카드를 오늘의 타로로 저장
      await saveTodayTarot(user.id, selectedCards[0], todayReading?.result.sections[0]?.body);
      setIsSaved(true);
      alert('타로 결과가 저장되었습니다!');
    } catch (error) {
      console.error('저장 오류:', error);
      alert('저장에 실패했습니다. 다시 시도해주세요.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section className={`today-fortune ${phase === 'result' ? 'today-fortune--result' : ''}`}>
      <div className="today-fortune__header">
        <h2 className="today-fortune__title">
          <span className="today-fortune__title-ornament">✦</span>
          오늘의 타로
          <span className="today-fortune__title-ornament">✦</span>
        </h2>
        {phase === 'ready' || phase === 'selecting' ? (
          <p className="today-fortune__instruction">
            3장의 카드를 선택하세요 ({selectedCards.length} / {SELECTED_CARDS_COUNT})
            {!isAdmin && <><br />하루에 한 번만 뽑을 수 있고, 뒤집은 카드는 되돌릴 수 없어요</>}
          </p>
        ) : phase === 'checking' ? (
          <p className="today-fortune__instruction">오늘의 카드를 확인하는 중...</p>
        ) : phase === 'spreading' ? (
          <p className="today-fortune__instruction">카드를 펼치는 중...</p>
        ) : phase === 'result' ? (
          <p className="today-fortune__instruction">오늘 당신에게 온 카드예요</p>
        ) : null}
      </div>

      {phase === 'result' ? (
        // 결과 표시
        <div className="today-fortune__result">
          <div className="today-fortune__result-cards">
            {selectedCards.map((card, index) => (
              <div key={card.id} className="today-fortune__result-card-wrapper">
                <TarotCardComponent
                  card={card}
                  isFlipped={true}
                  isSelected={false}
                  position={{ x: 0, y: 0, angle: 0, scale: 1 }}
                  onClick={() => {}}
                  disabled={true}
                />
                <div className="today-fortune__result-label">
                  {TODAY_POSITIONS[index]}
                </div>
                <div className="today-fortune__result-meaning">
                  {card.meaning}
                </div>
              </div>
            ))}
          </div>
          {todayReading && (
            <div className="ask-tarot__result today-fortune__reading">
              <ReadingBody reading={todayReading} />
            </div>
          )}
          <div className="today-fortune__result-actions">
            <button 
              className="today-fortune__save-button"
              onClick={handleSave}
              disabled={isSaving || isSaved}
              type="button"
            >
              {isSaving
                ? '저장 중...'
                : isSaved
                  ? '✓ 히스토리에 저장됐어요'
                  : isAuthenticated
                    ? '이 타로 저장하기'
                    : '이 타로를 당신의 이야기로 남길까요?'}
            </button>
            {isAdmin ? (
              <button
                className="today-fortune__reset-button"
                onClick={resetDeck}
                type="button"
              >
                다시 뽑기 (관리자)
              </button>
            ) : (
              <p className="today-fortune__limit-note">
                오늘의 타로는 하루에 한 번만 뽑을 수 있어요. 내일 새로운 카드로 만나요 🌙
              </p>
            )}
            <MorningAlarm />
          </div>
        </div>
      ) : (
        // 카드 덱 표시
        <div 
          ref={containerRef}
          className={`today-fortune__spread ${
            phase === 'spreading' ? 'today-fortune__spread--spreading' : ''
          } ${phase === 'ready' || phase === 'selecting' ? 'today-fortune__spread--ready' : ''}`}
        >
          {shuffledCards.map((card, index) => {
            const position = cardPositions[index] || { x: 400, y: 300, angle: 0, scale: 0.85, zIndex: 1 };
            const isSelected = selectedCards.find(c => c.id === card.id) !== undefined;
            const isFlipped = flippedCardIds.includes(card.id);
            const isDisabled = 
              phase === 'selecting' && 
              !isSelected && 
              selectedCards.length >= SELECTED_CARDS_COUNT;

            return (
              <TarotCardComponent
                key={card.id}
                card={card}
                isFlipped={isFlipped}
                isSelected={isSelected}
                position={position}
                onClick={() => handleCardClick(card)}
                disabled={isDisabled || phase === 'checking' || phase === 'spreading' || phase === 'initial'}
              />
            );
          })}
        </div>
      )}
      
      <LoginModal
        isOpen={showLoginModal}
        onClose={() => setShowLoginModal(false)}
        message="이 타로를 당신의 이야기로 남길까요?"
      />
    </section>
  );
};

