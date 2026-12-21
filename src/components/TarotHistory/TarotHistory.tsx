import React, { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { getTarotCards, getTarotHistory } from '../../services/tarotService';
import { Database } from '../../lib/supabase';
import { TarotCard } from '../../constants/tarotCards';
import { QuestionHistory } from './QuestionHistory';
import './TarotHistory.css';

type TarotReading = Database['public']['Tables']['tarot_readings']['Row'];

type HistoryTab = 'question' | 'today';

/**
 * 히스토리 화면
 * - 질문 타로: 과거 질문·카드·답변 다시 보기 + 결과 피드백(맞았는지) — 익명 사용자도 사용
 * - 오늘의 타로: 로그인한 사용자의 오늘의 타로 기록
 */
export const TarotHistory: React.FC = () => {
  const [tab, setTab] = useState<HistoryTab>('question');
  return (
    <section className="tarot-history">
      <h2 className="tarot-history__title">나의 타로 히스토리</h2>
      <div className="tarot-history__tabs" role="tablist">
        {([
          ['question', '💭 질문 타로'],
          ['today', '🎴 오늘의 타로'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`tarot-history__tab ${tab === id ? 'tarot-history__tab--active' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'question' ? <QuestionHistory /> : <TodayHistory />}
    </section>
  );
};

/** 로그인한 사용자의 오늘의 타로 기록 */
const TodayHistory: React.FC = () => {
  const { user, isAuthenticated } = useAuth();
  const [readings, setReadings] = useState<TarotReading[]>([]);
  const [loading, setLoading] = useState(true);
  const [cards, setCards] = useState<TarotCard[]>([]);

  useEffect(() => {
    const loadHistory = async () => {
      if (!isAuthenticated || !user?.id) {
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        const history = await getTarotHistory(user.id);
        setReadings(history);

        // reading.card_id 는 DB 카드 id 이므로 DB id 가 붙은 덱으로 찾음 (덱 순서 id 와 다름)
        setCards(await getTarotCards());
      } catch (error) {
        console.error('히스토리 로드 오류:', error);
      } finally {
        setLoading(false);
      }
    };

    loadHistory();
  }, [isAuthenticated, user?.id]);

  if (!isAuthenticated) {
    return (
      <div>
        <div className="tarot-history__empty">
          <p>로그인하면 타로 히스토리를 확인할 수 있어요</p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div>
        <div className="tarot-history__loading">
          <div className="tarot-history__loading-spinner">✨</div>
          <p>히스토리를 불러오는 중...</p>
        </div>
      </div>
    );
  }

  if (readings.length === 0) {
    return (
      <div>
        <div className="tarot-history__empty">
          <p>아직 저장된 타로가 없어요</p>
          <p className="tarot-history__empty-hint">
            오늘의 타로를 뽑고 저장해보세요
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="tarot-history__list">
        {readings.map((reading) => {
          const card = cards.find((c) => c.id === reading.card_id);
          if (!card) return null;

          const date = new Date(reading.created_at);
          const dateStr = date.toLocaleDateString('ko-KR', {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
          });

          return (
            <div key={reading.reading_id} className="tarot-history__item">
              <div className="tarot-history__card-wrapper">
                {/* 원형 배치용 TarotCard 컴포넌트(absolute·흐림 처리)는 쓰지 않고 카드 이미지만 표시 */}
                <img
                  className={`tarot-history__card-image ${reading.is_reversed ? 'tarot-history__card-image--reversed' : ''}`}
                  src={card.imageUrl}
                  alt={`${card.nameKo} (${card.name})`}
                  loading="lazy"
                />
              </div>
              <div className="tarot-history__content">
                <div className="tarot-history__header">
                  <h3 className="tarot-history__card-name">{card.nameKo}</h3>
                  <span className="tarot-history__date">{dateStr}</span>
                </div>
                <div className="tarot-history__type">
                  {reading.question_type === 'today' && '오늘의 타로'}
                  {reading.question_type === 'love' && '연애'}
                  {reading.question_type === 'career' && '커리어'}
                  {reading.question_type === 'money' && '금전'}
                  {reading.question_type === 'general' && '일반'}
                </div>
                {reading.reading_result && (
                  <p className="tarot-history__result">{reading.reading_result}</p>
                )}
                {reading.is_paid && (
                  <div className="tarot-history__badge">프리미엄</div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

