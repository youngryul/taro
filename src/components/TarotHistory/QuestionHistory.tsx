import React, { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { CATEGORY_BY_ID, SPREAD_BY_ID } from '../../data/knowledge';
import { cardImageUrl, CARD_BY_KEY } from '../../data/universalTarot';
import {
  loadReadings, OutcomeValue, Reading, readingsStore, saveOutcome, useStore,
} from '../../services/storage';
import { displayedResult, ReadingBody, ReadingCards } from '../AskTarot/AskTarot';
import '../AskTarot/AskTarot.css';
import './QuestionHistory.css';

export const OUTCOMES: { value: OutcomeValue; icon: string; label: string }[] = [
  { value: 'hit', icon: '🎯', label: '맞았어요' },
  { value: 'partial', icon: '🌗', label: '일부 맞았어요' },
  { value: 'miss', icon: '🌧️', label: '빗나갔어요' },
];
const OUTCOME_BY_VALUE = Object.fromEntries(OUTCOMES.map((o) => [o.value, o])) as Record<
  OutcomeValue,
  (typeof OUTCOMES)[number]
>;

type Filter = 'all' | 'pending' | OutcomeValue;

const formatDate = (t: number) =>
  new Date(t).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });

const daysAgo = (t: number) => {
  const d = Math.floor((Date.now() - t) / 86_400_000);
  return d <= 0 ? '오늘' : d === 1 ? '어제' : `${d}일 전`;
};

/**
 * 질문 타로 기록: 과거 질문 · 뽑은 카드 · 답변을 다시 보고,
 * 시간이 지난 뒤 답변이 맞았는지(결과 피드백)를 남기는 화면.
 * 남긴 피드백은 Edge Function(tarot-reading)이 다음 AI 답변 프롬프트에 반영합니다.
 */
export const QuestionHistory: React.FC = () => {
  const { uid } = useAuth();
  const all = useStore(readingsStore);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    setLoading(true);
    loadReadings().finally(() => setLoading(false));
  }, [uid]);

  // 관리자는 전체 답변을 불러오므로 내 답변만 (방금 만든 답변은 userId 가 비어 있음)
  const mine = all.filter((r) => !r.userId || r.userId === uid);
  const count = (f: Filter) =>
    f === 'all' ? mine.length : mine.filter((r) => (f === 'pending' ? !r.outcome : r.outcome?.value === f)).length;
  const visible = mine.filter(
    (r) => filter === 'all' || (filter === 'pending' ? !r.outcome : r.outcome?.value === filter)
  );
  const selected = mine.find((r) => r.id === selectedId) ?? null;

  if (selected) {
    return <HistoryDetail reading={selected} onBack={() => setSelectedId(null)} />;
  }

  if (loading && mine.length === 0) {
    return (
      <div className="qhist__empty">
        <div className="qhist__spinner">✨</div>
        <p>질문 기록을 불러오는 중...</p>
      </div>
    );
  }

  if (mine.length === 0) {
    return (
      <div className="qhist__empty">
        <p>아직 질문한 기록이 없어요</p>
        <p className="qhist__muted">‘질문 타로’에서 궁금한 것을 물어보세요</p>
      </div>
    );
  }

  const filters: { id: Filter; label: string }[] = [
    { id: 'all', label: '전체' },
    { id: 'pending', label: '⏳ 결과 기다리는 중' },
    ...OUTCOMES.map((o) => ({ id: o.value as Filter, label: `${o.icon} ${o.label}` })),
  ];

  return (
    <div className="qhist">
      <p className="qhist__intro">
        지난 질문의 결과가 나왔다면 맞았는지 알려 주세요. 남겨 주신 이야기는 다음 해석을 다듬는 데 쓰여요.
      </p>

      <div className="qhist__filters">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`ask-tarot__chip ${filter === f.id ? 'ask-tarot__chip--active' : ''}`}
            onClick={() => setFilter(f.id)}
          >
            {f.label} <span className="qhist__count">{count(f.id)}</span>
          </button>
        ))}
      </div>

      {visible.length === 0 && <p className="qhist__muted qhist__center">해당하는 기록이 없어요.</p>}

      <ul className="qhist__list">
        {visible.map((r) => (
          <li key={r.id}>
            <HistoryItem reading={r} onOpen={() => setSelectedId(r.id)} />
          </li>
        ))}
      </ul>
    </div>
  );
};

const HistoryItem: React.FC<{ reading: Reading; onOpen: () => void }> = ({ reading, onOpen }) => {
  const cat = CATEGORY_BY_ID[reading.category];
  const outcome = reading.outcome && OUTCOME_BY_VALUE[reading.outcome.value];
  return (
    <button type="button" className="qhist__item" onClick={onOpen}>
      <span className="qhist__item-top">
        <span>{cat.icon} {cat.name}</span>
        <span className="qhist__muted">{formatDate(reading.createdAt)} · {daysAgo(reading.createdAt)}</span>
      </span>
      <span className="qhist__item-q">“{reading.question}”</span>
      <span className="qhist__item-cards">
        {reading.cards.map((c, i) => (
          <img key={`${c.key}-${i}`} src={cardImageUrl(c.key)} alt={CARD_BY_KEY[c.key]?.nameKo ?? c.key} />
        ))}
        <span className="qhist__item-headline">{displayedResult(reading).headline}</span>
      </span>
      <span className="qhist__item-bottom">
        {outcome ? (
          <span className={`qhist__outcome qhist__outcome--${outcome.value}`}>
            {outcome.icon} {outcome.label}
          </span>
        ) : (
          <span className="qhist__outcome qhist__outcome--pending">결과 알려주기 ›</span>
        )}
      </span>
    </button>
  );
};

const HistoryDetail: React.FC<{ reading: Reading; onBack: () => void }> = ({ reading, onBack }) => {
  const cat = CATEGORY_BY_ID[reading.category];
  return (
    <div className="ask-tarot__result qhist__detail">
      <button type="button" className="ask-tarot__link qhist__back" onClick={onBack}>← 기록 목록</button>
      <p className="qhist__muted qhist__center">
        {formatDate(reading.createdAt)} · {cat.icon} {cat.name} · {SPREAD_BY_ID[reading.spread].name}
      </p>
      <p className="ask-tarot__result-question">“{reading.question}”</p>
      <ReadingCards reading={reading} size="sm" />
      <ReadingBody reading={reading} />
      <OutcomeForm key={reading.id} reading={reading} />
    </div>
  );
};

const OutcomeForm: React.FC<{ reading: Reading }> = ({ reading }) => {
  const [value, setValue] = useState<OutcomeValue | undefined>(reading.outcome?.value);
  const [note, setNote] = useState(reading.outcome?.note ?? '');
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const dirty = value !== reading.outcome?.value || note.trim() !== (reading.outcome?.note ?? '');

  const submit = async (next: OutcomeValue | undefined, nextNote: string) => {
    setStatus('saving');
    const ok = await saveOutcome(reading.id, next, nextNote);
    setStatus(ok ? 'saved' : 'error');
  };

  const clear = () => {
    setValue(undefined);
    setNote('');
    submit(undefined, '');
  };

  return (
    <article className="ask-tarot__block qhist__form">
      <h4>이 답변, 실제로는 어땠나요?</h4>
      {reading.outcome && (
        <p className="qhist__muted">
          {formatDate(reading.outcome.at)}에 남긴 피드백이에요. 언제든 고칠 수 있어요.
        </p>
      )}
      <div className="qhist__choices">
        {OUTCOMES.map((o) => (
          <button
            key={o.value}
            type="button"
            className={`qhist__choice qhist__choice--${o.value} ${value === o.value ? 'qhist__choice--on' : ''}`}
            onClick={() => {
              setValue(o.value);
              setStatus('idle');
            }}
          >
            <span aria-hidden>{o.icon}</span>
            {o.label}
          </button>
        ))}
      </div>
      <textarea
        className="ask-tarot__input"
        rows={3}
        maxLength={500}
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
          setStatus('idle');
        }}
        placeholder="실제로 어떻게 됐나요? 어떤 부분이 맞았고 어떤 부분이 달랐는지 적어 주시면 다음 해석에 반영돼요. (선택)"
      />
      <div className="qhist__form-actions">
        {reading.outcome && (
          <button type="button" className="ask-tarot__link" onClick={clear} disabled={status === 'saving'}>
            피드백 지우기
          </button>
        )}
        <span className="qhist__status">
          {status === 'saved' && '고마워요! 다음 해석에 반영할게요 ✨'}
          {status === 'error' && '저장하지 못했어요. 잠시 후 다시 시도해 주세요.'}
        </span>
        <button
          type="button"
          className="ask-tarot__primary qhist__save"
          disabled={!value || !dirty || status === 'saving'}
          onClick={() => submit(value, note)}
        >
          {status === 'saving' ? '저장 중...' : reading.outcome ? '수정하기' : '피드백 남기기'}
        </button>
      </div>
    </article>
  );
};
