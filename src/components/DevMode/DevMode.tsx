import React, { useEffect, useMemo, useRef, useState } from 'react';
import './DevMode.css';
import { ReadingCards } from '../AskTarot/AskTarot';
import { ALL_CARDS, CARD_BY_KEY, cardImageUrl } from '../../data/universalTarot';
import { CATEGORIES, CATEGORY_BY_ID, CategoryId, SPREAD_BY_ID } from '../../data/knowledge';
import { comboTitle, ENGINE_VERSION, generateReading, readingToText } from '../../services/readingEngine';
import {
  CardCombo, comboKey, docCombo, DOC_COMBOS, REDUCTION_SUGGESTIONS, resolveCombos, sortPair,
} from '../../data/combinations';
import {
  combosStore, deleteReading, devModeStore, exportAll, importAll, isAdminStore, loadReadings, overridesStore,
  Reading, readingsStore, removeCombo, replaceReadingResult, resetCombo, ReviewStatus, saveCardOverride,
  saveCombo, updateReview, useStore,
} from '../../services/storage';
import { useAuth } from '../../contexts/AuthContext';
import { OUTCOMES } from '../TarotHistory/QuestionHistory';

const OUTCOME_ICON = Object.fromEntries(OUTCOMES.map((o) => [o.value, o.icon])) as Record<string, string>;
const OUTCOME_LABEL = Object.fromEntries(OUTCOMES.map((o) => [o.value, `${o.icon} ${o.label}`])) as Record<string, string>;

type Tab = 'readings' | 'cards' | 'combos' | 'stats' | 'backup';
type Pair = [string, string];

const STATUS_LABEL: Record<ReviewStatus, string> = {
  new: '미검토',
  'needs-work': '보완 필요',
  reviewed: '검토 완료',
};

const formatDate = (t: number) =>
  new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * 개발자 모드
 * - 답변 모음: 모든 질문/답변을 모아 보고, 평가·메모·보완 답변 작성
 * - 카드 해석: 카드별·카테고리별 해석을 보완 → 다음 답변부터 반영
 * - 통계 / 백업
 */
export const DevMode: React.FC = () => {
  const [tab, setTab] = useState<Tab>('readings');
  const [focusCard, setFocusCard] = useState<string>('m0');
  const [focusCombo, setFocusCombo] = useState<Pair>(DOC_COMBOS[0].cards);
  const [loading, setLoading] = useState(true);
  const isAdmin = useStore(isAdminStore);
  const { uid } = useAuth();

  // 관리자면 전체 답변, 아니면 내 답변만 (RLS 가 결정)
  useEffect(() => {
    if (!uid) return;
    setLoading(true);
    loadReadings().finally(() => setLoading(false));
  }, [uid, isAdmin]);

  const openCard = (key: string) => {
    setFocusCard(key);
    setTab('cards');
  };

  const openCombo = (pair: Pair) => {
    setFocusCombo(sortPair(pair[0], pair[1]));
    setTab('combos');
  };

  return (
    <section className="dev">
      <header className="dev__header">
        <h2>🛠 개발자 모드</h2>
        <nav className="dev__tabs">
          {([
            ['readings', '답변 모음'],
            ['cards', '카드 해석 보완'],
            ['combos', '카드 조합'],
            ['stats', '통계'],
            ['backup', '백업'],
          ] as [Tab, string][]).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`dev__tab ${tab === id ? 'dev__tab--active' : ''}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </nav>
        <button type="button" className="dev__ghost" onClick={() => devModeStore.set(false)}>
          개발자 모드 끄기
        </button>
      </header>

      {!isAdmin && (
        <div className="dev__review dev__notice">
          <h4>관리자 권한이 없습니다 — 지금은 내 답변만 보이고, 검토·카드 해석 저장은 서버에서 거부됩니다.</h4>
          <p className="dev__muted">Supabase SQL Editor 에서 아래를 실행한 뒤 새로고침하세요.</p>
          <pre className="dev__pre">{`insert into public.tarot_admins (user_id) values ('${uid ?? '로그인 세션 없음 — Anonymous sign-ins 를 켜 주세요'}');`}</pre>
        </div>
      )}
      {loading && <p className="dev__muted">서버에서 불러오는 중...</p>}

      <div className="dev__body">
        {tab === 'readings' && <ReadingsTab onOpenCard={openCard} onOpenCombo={openCombo} />}
        {tab === 'cards' && <CardsTab cardKey={focusCard} onSelect={setFocusCard} />}
        {tab === 'combos' && <CombosTab pair={focusCombo} onSelect={setFocusCombo} />}
        {tab === 'stats' && <StatsTab onOpenCard={openCard} />}
        {tab === 'backup' && <BackupTab />}
      </div>
    </section>
  );
};

/* ───────────────────────── 답변 모음 ───────────────────────── */

const ReadingsTab: React.FC<{
  onOpenCard: (key: string) => void;
  onOpenCombo: (pair: Pair) => void;
}> = ({ onOpenCard, onOpenCombo }) => {
  const readings = useStore(readingsStore);
  const [category, setCategory] = useState<CategoryId | 'all'>('all');
  const [status, setStatus] = useState<ReviewStatus | 'all'>('all');
  const [feedback, setFeedback] = useState<'all' | 'up' | 'down'>('all');
  const [outcome, setOutcome] = useState<'all' | 'none' | 'hit' | 'partial' | 'miss'>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filtered = readings.filter(
    (r) =>
      (category === 'all' || r.category === category) &&
      (status === 'all' || r.review.status === status) &&
      (feedback === 'all' || r.userFeedback === feedback) &&
      (outcome === 'all' || (outcome === 'none' ? !r.outcome : r.outcome?.value === outcome)) &&
      (!query || r.question.includes(query))
  );
  const selected = readings.find((r) => r.id === selectedId) ?? filtered[0] ?? null;

  return (
    <div className="dev__split">
      <aside className="dev__list">
        <div className="dev__filters">
          <input placeholder="질문 검색" value={query} onChange={(e) => setQuery(e.target.value)} />
          <select value={category} onChange={(e) => setCategory(e.target.value as CategoryId | 'all')}>
            <option value="all">전체 카테고리</option>
            {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value as ReviewStatus | 'all')}>
            <option value="all">전체 상태</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select value={feedback} onChange={(e) => setFeedback(e.target.value as 'all' | 'up' | 'down')}>
            <option value="all">사용자 반응 전체</option>
            <option value="up">👍 도움됨</option>
            <option value="down">👎 아쉬움</option>
          </select>
          <select value={outcome} onChange={(e) => setOutcome(e.target.value as typeof outcome)}>
            <option value="all">결과 피드백 전체</option>
            <option value="none">결과 피드백 없음</option>
            {OUTCOMES.map((o) => <option key={o.value} value={o.value}>{o.icon} {o.label}</option>)}
          </select>
        </div>
        <p className="dev__count">{filtered.length}개 / 전체 {readings.length}개</p>
        {filtered.length === 0 && (
          <p className="dev__empty">아직 답변이 없습니다. ‘질문 타로’에서 질문을 해 보세요.</p>
        )}
        <ul>
          {filtered.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                className={`dev__item ${selected?.id === r.id ? 'dev__item--active' : ''}`}
                onClick={() => setSelectedId(r.id)}
              >
                <span className="dev__item-top">
                  <span>{CATEGORY_BY_ID[r.category].icon} {CATEGORY_BY_ID[r.category].name}</span>
                  <span className={`dev__status dev__status--${r.review.status}`}>{STATUS_LABEL[r.review.status]}</span>
                </span>
                <span className="dev__item-q">{r.question}</span>
                <span className="dev__item-meta">
                  {formatDate(r.createdAt)} · {r.cards.map((c) => CARD_BY_KEY[c.key].nameKo).join(', ')}
                  {r.userFeedback && ` · ${r.userFeedback === 'up' ? '👍' : '👎'}`}
                  {r.outcome && ` · ${OUTCOME_ICON[r.outcome.value]}`}
                  {r.review.rating ? ` · ★${r.review.rating}` : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <div className="dev__detail">
        {selected ? (
          <ReadingDetail key={selected.id} reading={selected} onOpenCard={onOpenCard} onOpenCombo={onOpenCombo} />
        ) : (
          <p className="dev__empty">왼쪽에서 답변을 선택하세요.</p>
        )}
      </div>
    </div>
  );
};

const ReadingDetail: React.FC<{
  reading: Reading;
  onOpenCard: (key: string) => void;
  onOpenCombo: (pair: Pair) => void;
}> = ({ reading, onOpenCard, onOpenCombo }) => {
  const overrides = useStore(overridesStore);
  const comboOverrides = useStore(combosStore);
  const combos = useMemo(() => resolveCombos(comboOverrides), [comboOverrides]);
  const [note, setNote] = useState(reading.review.note ?? '');
  const [improved, setImproved] = useState(reading.review.improvedAnswer ?? '');
  const [saved, setSaved] = useState(false);
  const cat = CATEGORY_BY_ID[reading.category];

  // 현재 카드 해석(보완 포함)으로 다시 만들면 어떻게 바뀌는지 미리보기
  const regenerated = useMemo(
    () => generateReading({ ...reading, overrides, combos }),
    [reading, overrides, combos]
  );
  // 이 답변에 나온 카드로 만들 수 있는 모든 두 장 조합
  const pairs: Pair[] = reading.cards.flatMap((c, i) =>
    reading.cards.slice(i + 1).map((d): Pair => [c.key, d.key])
  );
  const currentText = readingToText(reading.result);
  const regeneratedText = readingToText(regenerated);
  const changed = currentText !== regeneratedText;

  const saveReview = (status?: ReviewStatus) => {
    updateReview(reading.id, {
      note,
      improvedAnswer: improved,
      ...(status ? { status } : {}),
    });
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1500);
  };

  return (
    <div className="dev__reading">
      <div className="dev__reading-head">
        <div>
          <p className="dev__muted">
            {formatDate(reading.createdAt)} · {cat.icon} {cat.name} · {SPREAD_BY_ID[reading.spread].name} · 엔진 v{reading.engineVersion}
          </p>
          <h3>“{reading.question}”</h3>
        </div>
        <button
          type="button"
          className="dev__danger"
          onClick={() => window.confirm('이 답변 기록을 삭제할까요?') && deleteReading(reading.id)}
        >
          삭제
        </button>
      </div>

      <ReadingCards reading={reading} size="sm" />

      <div className="dev__grid2">
        <div>
          {reading.outcome && (
            <div className="dev__review">
              <h4>사용자 결과 피드백 <small>({formatDate(reading.outcome.at)})</small></h4>
              <p><strong>{OUTCOME_LABEL[reading.outcome.value]}</strong></p>
              {reading.outcome.note && <pre className="dev__pre">{reading.outcome.note}</pre>}
            </div>
          )}
          <h4>생성된 답변 {reading.userFeedback && <small>(사용자 {reading.userFeedback === 'up' ? '👍' : '👎'})</small>}</h4>
          <pre className="dev__pre">{currentText}</pre>
          {reading.ai && (
            <>
              <h4>AI 답변 <small>({reading.ai.model}) · 사용자에게 보여진 답변</small></h4>
              <pre className="dev__pre">{readingToText(reading.ai.result)}</pre>
            </>
          )}
        </div>
        <div>
          <h4>
            현재 해석으로 재생성 {changed ? <small className="dev__changed">· 달라짐</small> : <small>· 동일</small>}
          </h4>
          <pre className="dev__pre">{regeneratedText}</pre>
          {changed && (
            <button
              type="button"
              className="dev__btn"
              onClick={() => replaceReadingResult(reading.id, regenerated, ENGINE_VERSION)}
            >
              재생성 답변으로 교체
            </button>
          )}
        </div>
      </div>

      <div className="dev__review">
        <h4>검토</h4>
        <div className="dev__row">
          <span>평점</span>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              className={`dev__star ${(reading.review.rating ?? 0) >= n ? 'dev__star--on' : ''}`}
              onClick={() => updateReview(reading.id, { rating: reading.review.rating === n ? undefined : n })}
            >
              ★
            </button>
          ))}
          <span className="dev__spacer" />
          {(Object.keys(STATUS_LABEL) as ReviewStatus[]).map((s) => (
            <button
              key={s}
              type="button"
              className={`dev__pill ${reading.review.status === s ? 'dev__pill--on' : ''}`}
              onClick={() => saveReview(s)}
            >
              {STATUS_LABEL[s]}
            </button>
          ))}
        </div>
        <label className="dev__label">
          메모 (무엇이 아쉬웠는지, 다음에 고칠 점)
          <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <label className="dev__label">
          보완 답변 — 저장하면 사용자 화면에 ‘타로 마스터의 답변’으로 대신 보여집니다
          <textarea rows={8} value={improved} onChange={(e) => setImproved(e.target.value)} />
        </label>
        <div className="dev__row">
          <button type="button" className="dev__ghost" onClick={() => setImproved(currentText)}>
            생성 답변을 복사해서 시작
          </button>
          <span className="dev__spacer" />
          {saved && <span className="dev__saved">저장됨 ✓</span>}
          <button type="button" className="dev__btn" onClick={() => saveReview()}>검토 저장</button>
        </div>
      </div>

      <div className="dev__review">
        <h4>카드 해석에 반영 — ‘{cat.name}’ 질문에서 이 카드가 나오면 다음부터 이 문장을 사용</h4>
        {reading.cards.map((c) => (
          <CategoryOverrideEditor
            key={c.key}
            cardKey={c.key}
            category={reading.category}
            onOpenCard={onOpenCard}
          />
        ))}
      </div>

      {pairs.length > 0 && (
        <div className="dev__review">
          <h4>카드 조합 — 이 두 카드가 함께 나오면 다음부터 이 해석을 덧붙임 (모든 카테고리 공통)</h4>
          {pairs.map((p) => (
            <ComboEditor key={comboKey(p[0], p[1])} pair={p} onOpen={() => onOpenCombo(p)} />
          ))}
        </div>
      )}
    </div>
  );
};

/* ───────────────────────── 카드 조합 편집기 ───────────────────────── */

const COMBO_SOURCE_LABEL: Record<CardCombo['source'], string> = {
  doc: '문서 규칙',
  edited: '문서 규칙 · 수정됨',
  custom: '추가한 규칙',
};

/** 두 카드 조합 한 개의 해석을 추가/수정/끄기 */
const ComboEditor: React.FC<{ pair: Pair; onOpen?: () => void }> = ({ pair, onOpen }) => {
  const overrides = useStore(combosStore);
  const id = comboKey(pair[0], pair[1]);
  const docRule = docCombo(id);
  const ov = overrides[id];
  const active = useMemo(() => resolveCombos(overrides).find((c) => c.id === id), [overrides, id]);
  const initial = active?.meaning ?? '';
  const [text, setText] = useState(initial);
  useEffect(() => setText(initial), [initial]);

  const dirty = text.trim() !== initial;
  const status = active
    ? COMBO_SOURCE_LABEL[active.source]
    : ov?.disabled ? '문서 규칙 · 꺼짐' : '규칙 없음';

  return (
    <div className="dev__override dev__combo">
      <div className="dev__combo-cards">
        {pair.map((k) => <img key={k} src={cardImageUrl(k)} alt={CARD_BY_KEY[k].nameKo} />)}
      </div>
      <div className="dev__override-body">
        <div className="dev__row">
          <strong>{comboTitle({ cards: pair })}</strong>
          <span className={`dev__combo-status ${active ? 'dev__combo-status--on' : ''}`}>{status}</span>
          <span className="dev__spacer" />
          {onOpen && <button type="button" className="dev__ghost" onClick={onOpen}>조합 탭에서 열기</button>}
        </div>
        {docRule?.docNote && <p className="dev__muted">문서 메모: ‘{docRule.docNote}’</p>}
        <textarea
          rows={3}
          value={text}
          placeholder={docRule ? `문서 해석: ${docRule.meaning}` : '두 카드가 함께 나올 때의 해석을 적어 주세요.'}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="dev__row">
          {docRule && ov && (
            <button type="button" className="dev__ghost" onClick={() => resetCombo(pair[0], pair[1])}>
              문서 해석으로 되돌리기
            </button>
          )}
          {active && (
            <button
              type="button"
              className="dev__ghost"
              onClick={() =>
                window.confirm(docRule ? '문서 규칙을 끌까요? (나중에 다시 저장하면 켜집니다)' : '이 조합 규칙을 삭제할까요?') &&
                removeCombo(pair[0], pair[1])
              }
            >
              {docRule ? '끄기' : '삭제'}
            </button>
          )}
          <span className="dev__spacer" />
          <button
            type="button"
            className="dev__btn"
            disabled={!text.trim() || (!dirty && !!active)}
            onClick={() => saveCombo(pair[0], pair[1], text)}
          >
            {active ? (dirty ? '저장' : '저장됨') : '규칙 추가'}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ───────────────────────── 카드 조합 탭 ───────────────────────── */

const CardSelect: React.FC<{ value: string; onChange: (key: string) => void }> = ({ value, onChange }) => (
  <select value={value} onChange={(e) => onChange(e.target.value)}>
    {ALL_CARDS.map((c) => (
      <option key={c.key} value={c.key}>
        {c.type === 'major' ? `${c.number}. ` : ''}{c.nameKo} ({c.name})
      </option>
    ))}
  </select>
);

const CombosTab: React.FC<{ pair: Pair; onSelect: (pair: Pair) => void }> = ({ pair, onSelect }) => {
  const overrides = useStore(combosStore);
  const readings = useStore(readingsStore);
  const combos = useMemo(() => resolveCombos(overrides), [overrides]);
  const [newA, setNewA] = useState('m0');
  const [newB, setNewB] = useState('m1');
  const [query, setQuery] = useState('');

  const activeIds = new Set(combos.map((c) => c.id));
  const disabledDocs = DOC_COMBOS.filter((d) => overrides[d.id]?.disabled);
  const suggestions = REDUCTION_SUGGESTIONS.filter((s) => !activeIds.has(comboKey(s.cards[0], s.cards[1])));
  const selectedId = comboKey(pair[0], pair[1]);
  const matches = (c: { cards: Pair }) => !query || comboTitle(c).includes(query);

  const appearances = readings.filter((r) => {
    const keys = r.cards.map((c) => c.key);
    return keys.includes(pair[0]) && keys.includes(pair[1]);
  });

  const item = (c: { id: string; cards: Pair }, meta: string, extra = '') => (
    <li key={c.id}>
      <button
        type="button"
        className={`dev__item ${c.id === selectedId ? 'dev__item--active' : ''} ${extra}`}
        onClick={() => onSelect(c.cards)}
      >
        <span className="dev__item-q">{comboTitle(c)}</span>
        <span className="dev__item-meta">{meta}</span>
      </button>
    </li>
  );

  return (
    <div className="dev__split">
      <aside className="dev__list">
        <div className="dev__filters">
          <input placeholder="카드 이름으로 검색" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>

        <div className="dev__combo-new">
          <span className="dev__muted">새 조합</span>
          <CardSelect value={newA} onChange={setNewA} />
          <CardSelect value={newB} onChange={setNewB} />
          <button
            type="button"
            className="dev__btn"
            disabled={newA === newB}
            onClick={() => onSelect(sortPair(newA, newB))}
          >
            {newA === newB ? '서로 다른 카드를 고르세요' : '이 조합 편집'}
          </button>
        </div>

        <p className="dev__count">사용 중인 규칙 {combos.length}개</p>
        <ul>{combos.filter(matches).map((c) => item(c, COMBO_SOURCE_LABEL[c.source]))}</ul>

        {disabledDocs.length > 0 && (
          <>
            <p className="dev__count">꺼 둔 문서 규칙</p>
            <ul>{disabledDocs.filter(matches).map((c) => item(c, '꺼짐', 'dev__item--off'))}</ul>
          </>
        )}

        {suggestions.length > 0 && (
          <>
            <p className="dev__count">문서 수 축약(예: 1+3=4)으로 이어지는 후보</p>
            <ul>
              {suggestions
                .map((s) => ({ ...s, id: comboKey(s.cards[0], s.cards[1]) }))
                .filter(matches)
                .map((s) => item(s, s.label, 'dev__item--off'))}
            </ul>
          </>
        )}
      </aside>

      <div className="dev__detail">
        <div className="dev__review">
          <ComboEditor key={selectedId} pair={pair} />
        </div>
        <div className="dev__review">
          <h4>두 카드의 문서 원문</h4>
          <div className="dev__grid2">
            {pair.map((k) => (
              <div key={k}>
                <strong>{CARD_BY_KEY[k].nameKo}</strong> <span className="dev__muted">{CARD_BY_KEY[k].astro}</span>
                <ul className="dev__notes">
                  {CARD_BY_KEY[k].notes.map((n) => <li key={n}>{n}</li>)}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <p className="dev__muted">이 두 카드가 함께 나온 답변 {appearances.length}건</p>
      </div>
    </div>
  );
};

const CategoryOverrideEditor: React.FC<{
  cardKey: string;
  category: CategoryId;
  compact?: boolean;
  onOpenCard?: (key: string) => void;
}> = ({ cardKey, category, compact = false, onOpenCard }) => {
  const overrides = useStore(overridesStore);
  const card = CARD_BY_KEY[cardKey];
  const initial = overrides[cardKey]?.byCategory?.[category] ?? '';
  const [text, setText] = useState(initial);
  const dirty = text !== initial;

  return (
    <div className="dev__override">
      {!compact && <img src={cardImageUrl(cardKey)} alt={card.nameKo} />}
      <div className="dev__override-body">
        {!compact && (
          <div className="dev__row">
            <strong>{card.nameKo}</strong>
            <span className="dev__muted">{card.name} · {card.astro}</span>
            <span className="dev__spacer" />
            {onOpenCard && (
              <button type="button" className="dev__ghost" onClick={() => onOpenCard(cardKey)}>카드 사전 열기</button>
            )}
          </div>
        )}
        <textarea
          rows={3}
          value={text}
          placeholder={`비워 두면 문서 해석을 사용합니다: ${card.summary}`}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="dev__row">
          <span className="dev__spacer" />
          <button
            type="button"
            className="dev__btn"
            disabled={!dirty}
            onClick={() => saveCardOverride(cardKey, { byCategory: { [category]: text } })}
          >
            {dirty ? '반영' : '반영됨'}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ───────────────────────── 카드 해석 보완 ───────────────────────── */

const CardsTab: React.FC<{ cardKey: string; onSelect: (key: string) => void }> = ({ cardKey, onSelect }) => {
  const overrides = useStore(overridesStore);
  const readings = useStore(readingsStore);
  const [query, setQuery] = useState('');
  const card = CARD_BY_KEY[cardKey];

  const appearances = readings.filter((r) => r.cards.some((c) => c.key === cardKey));
  const rated = appearances.filter((r) => r.review.rating);
  const avg = rated.length ? rated.reduce((s, r) => s + (r.review.rating ?? 0), 0) / rated.length : null;

  const list = ALL_CARDS.filter(
    (c) => !query || c.nameKo.includes(query) || c.name.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="dev__split">
      <aside className="dev__list">
        <div className="dev__filters">
          <input placeholder="카드 검색 (예: 여제, cups)" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <ul className="dev__card-list">
          {list.map((c) => {
            const o = overrides[c.key];
            const n = (o?.summary ? 1 : 0) + Object.keys(o?.byCategory ?? {}).length;
            return (
              <li key={c.key}>
                <button
                  type="button"
                  className={`dev__item dev__item--card ${c.key === cardKey ? 'dev__item--active' : ''}`}
                  onClick={() => onSelect(c.key)}
                >
                  <img src={cardImageUrl(c.key)} alt="" loading="lazy" />
                  <span>
                    {c.nameKo}
                    <small>{c.name}</small>
                  </span>
                  {n > 0 && <span className="dev__badge">{n}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      <div className="dev__detail">
        <div className="dev__card-head">
          <img src={cardImageUrl(cardKey)} alt={card.nameKo} />
          <div>
            <h3>{card.nameKo} <small>{card.name}</small></h3>
            <p className="dev__muted">{card.astro} · 키워드: {card.keywords.join(', ')}</p>
            <p className="dev__muted">
              뽑힌 횟수 {appearances.length}회{avg !== null && ` · 포함된 답변 평균 ★${avg.toFixed(1)}`}
            </p>
            <h4>문서 원문</h4>
            <ul className="dev__notes">
              {card.notes.map((n) => <li key={n}>{n}</li>)}
            </ul>
          </div>
        </div>

        <SummaryEditor key={cardKey} cardKey={cardKey} />

        <div className="dev__review">
          <h4>카테고리별 해석 (있으면 이 문장이 우선 사용됨)</h4>
          {CATEGORIES.map((c) => (
            <div key={`${cardKey}-${c.id}`} className="dev__cat-override">
              <span className="dev__cat-label">{c.icon} {c.name}</span>
              <CategoryOverrideEditor cardKey={cardKey} category={c.id} compact />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const SummaryEditor: React.FC<{ cardKey: string }> = ({ cardKey }) => {
  const overrides = useStore(overridesStore);
  const saved = overrides[cardKey]?.summary ?? '';
  const [summary, setSummary] = useState(saved);

  return (
    <div className="dev__review">
      <h4>기본 요약 (모든 카테고리 공통)</h4>
      <textarea
        rows={2}
        value={summary}
        placeholder={CARD_BY_KEY[cardKey].summary}
        onChange={(e) => setSummary(e.target.value)}
      />
      <div className="dev__row">
        <span className="dev__muted">비워 두면 문서 요약을 사용합니다.</span>
        <span className="dev__spacer" />
        <button
          type="button"
          className="dev__btn"
          disabled={summary === saved}
          onClick={() => saveCardOverride(cardKey, { summary })}
        >
          저장
        </button>
      </div>
    </div>
  );
};

/* ───────────────────────── 통계 ───────────────────────── */

const StatsTab: React.FC<{ onOpenCard: (key: string) => void }> = ({ onOpenCard }) => {
  const readings = useStore(readingsStore);
  const overrides = useStore(overridesStore);
  const comboCount = resolveCombos(useStore(combosStore)).length;

  const byCategory =CATEGORIES.map((c) => ({ c, n: readings.filter((r) => r.category === c.id).length }));
  const maxCat = Math.max(1, ...byCategory.map((x) => x.n));
  const up = readings.filter((r) => r.userFeedback === 'up').length;
  const down = readings.filter((r) => r.userFeedback === 'down').length;
  const outcomeCount = (v: string) => readings.filter((r) => r.outcome?.value === v).length;
  const withOutcome = readings.filter((r) => r.outcome).length;
  // 맞음 1점, 일부 0.5점으로 계산한 적중률
  const hitRate = withOutcome
    ? Math.round(((outcomeCount('hit') + outcomeCount('partial') * 0.5) / withOutcome) * 100)
    : null;
  const reviewed = readings.filter((r) => r.review.status === 'reviewed').length;
  const needs = readings.filter((r) => r.review.status === 'needs-work').length;
  const rated = readings.filter((r) => r.review.rating);
  const avg = rated.length ? rated.reduce((s, r) => s + (r.review.rating ?? 0), 0) / rated.length : null;
  const overrideCount = Object.values(overrides).reduce(
    (s, o) => s + (o.summary ? 1 : 0) + Object.keys(o.byCategory ?? {}).length, 0
  );

  const cardCount = new Map<string, number>();
  readings.forEach((r) => r.cards.forEach((c) => cardCount.set(c.key, (cardCount.get(c.key) ?? 0) + 1)));
  const top = Array.from(cardCount.entries()).sort((a, b) => b[1] - a[1]).slice(0, 10);

  return (
    <div className="dev__stats">
      <div className="dev__tiles">
        <Tile label="전체 답변" value={readings.length} />
        <Tile label="검토 완료" value={`${reviewed}`} sub={readings.length ? `${Math.round((reviewed / readings.length) * 100)}%` : ''} />
        <Tile label="보완 필요" value={needs} />
        <Tile label="사용자 반응" value={`👍 ${up} · 👎 ${down}`} />
        <Tile
          label="결과 피드백"
          value={OUTCOMES.map((o) => `${o.icon} ${outcomeCount(o.value)}`).join(' · ')}
          sub={hitRate !== null ? `적중률 ${hitRate}% (${withOutcome}건)` : '아직 없음'}
        />
        <Tile label="평균 평점" value={avg !== null ? `★ ${avg.toFixed(2)}` : '-'} sub={`${rated.length}건 평가`} />
        <Tile label="보완한 해석" value={overrideCount} />
        <Tile label="카드 조합 규칙" value={comboCount} />
      </div>

      <VersionCompare readings={readings} />

      <div className="dev__review">
        <h4>카테고리별 질문 수</h4>
        {byCategory.map(({ c, n }) => (
          <div key={c.id} className="dev__bar">
            <span>{c.icon} {c.name}</span>
            <div><i style={{ width: `${(n / maxCat) * 100}%` }} /></div>
            <b>{n}</b>
          </div>
        ))}
      </div>

      <div className="dev__review">
        <h4>가장 많이 나온 카드</h4>
        {top.length === 0 && <p className="dev__empty">데이터가 없습니다.</p>}
        <div className="dev__top-cards">
          {top.map(([key, n]) => (
            <button key={key} type="button" onClick={() => onOpenCard(key)}>
              <img src={cardImageUrl(key)} alt="" />
              <span>{CARD_BY_KEY[key].nameKo}</span>
              <b>{n}회</b>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

/* ───────── 엔진 버전별 비교 ───────── */

type AiFilter = 'all' | 'no-ai' | 'ai-only';

/** 이보다 적으면 비율·평균을 믿기 어려움 */
const MIN_SAMPLE = 5;

interface VersionRow {
  version: number;
  total: number;
  rated: number;
  avg: number | null;
  up: number;
  down: number;
  /** 👍 / (👍 + 👎) */
  upRate: number | null;
}

function summarizeByVersion(readings: Reading[]): VersionRow[] {
  const groups = new Map<number, Reading[]>();
  readings.forEach((r) => groups.set(r.engineVersion, [...(groups.get(r.engineVersion) ?? []), r]));
  return Array.from(groups.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([version, rs]) => {
      const ratings = rs.map((r) => r.review.rating).filter((n): n is number => !!n);
      const up = rs.filter((r) => r.userFeedback === 'up').length;
      const down = rs.filter((r) => r.userFeedback === 'down').length;
      return {
        version,
        total: rs.length,
        rated: ratings.length,
        avg: ratings.length ? ratings.reduce((s, n) => s + n, 0) / ratings.length : null,
        up,
        down,
        upRate: up + down ? up / (up + down) : null,
      };
    });
}

const VersionCompare: React.FC<{ readings: Reading[] }> = ({ readings }) => {
  const [aiFilter, setAiFilter] = useState<AiFilter>('all');
  const scoped = readings.filter((r) =>
    aiFilter === 'all' ? true : aiFilter === 'ai-only' ? !!r.ai : !r.ai
  );
  const rows = summarizeByVersion(scoped);
  // 표본이 충분한 버전 중 최고값 강조
  const bestAvg = Math.max(...rows.filter((r) => r.rated >= MIN_SAMPLE && r.avg !== null).map((r) => r.avg as number));
  const bestUp = Math.max(...rows.filter((r) => r.up + r.down >= MIN_SAMPLE && r.upRate !== null).map((r) => r.upRate as number));

  return (
    <div className="dev__review">
      <div className="dev__row">
        <h4>엔진 버전별 비교</h4>
        <span className="dev__spacer" />
        <select className="dev__vfilter" value={aiFilter} onChange={(e) => setAiFilter(e.target.value as AiFilter)}>
          <option value="all">AI 답변 포함 (전체)</option>
          <option value="no-ai">규칙 엔진 답변만 (AI 제외)</option>
          <option value="ai-only">AI 답변이 보여진 것만</option>
        </select>
      </div>
      {rows.length === 0 ? (
        <p className="dev__empty">데이터가 없습니다.</p>
      ) : (
        <table className="dev__vtable">
          <thead>
            <tr>
              <th>버전</th>
              <th>답변</th>
              <th>평균 평점</th>
              <th>👍 / 👎</th>
              <th>👍 비율</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const fewRated = r.rated < MIN_SAMPLE;
              const fewReactions = r.up + r.down < MIN_SAMPLE;
              return (
                <tr key={r.version}>
                  <td>
                    v{r.version}
                    {r.version === ENGINE_VERSION && <span className="dev__vbadge">현재</span>}
                  </td>
                  <td>{r.total}</td>
                  <td>
                    {r.avg !== null ? (
                      <div className="dev__vmetric">
                        <div className="dev__vbar"><i style={{ width: `${(r.avg / 5) * 100}%` }} /></div>
                        <b className={!fewRated && r.avg === bestAvg ? 'dev__vbest' : ''}>★ {r.avg.toFixed(2)}</b>
                        <small>{r.rated}건{fewRated && ' · 표본 적음'}</small>
                      </div>
                    ) : (
                      <span className="dev__muted">평가 없음</span>
                    )}
                  </td>
                  <td>👍 {r.up} · 👎 {r.down}</td>
                  <td>
                    {r.upRate !== null ? (
                      <div className="dev__vmetric">
                        <div className="dev__vbar dev__vbar--split">
                          <i style={{ width: `${r.upRate * 100}%` }} />
                        </div>
                        <b className={!fewReactions && r.upRate === bestUp ? 'dev__vbest' : ''}>
                          {Math.round(r.upRate * 100)}%
                        </b>
                        <small>{r.up + r.down}건{fewReactions && ' · 표본 적음'}</small>
                      </div>
                    ) : (
                      <span className="dev__muted">반응 없음</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="dev__muted">
        버전은 답변을 만든 규칙 엔진 기준이에요. ‘재생성 답변으로 교체’하면 버전이 바뀌어 이전 반응도 새 버전에 묶이고,
        AI 답변이 있으면 사용자는 AI 문장에 반응한 것이라 엔진 비교에는 ‘AI 제외’가 더 정확해요.
        {' '}{MIN_SAMPLE}건 미만은 ‘표본 적음’으로 표시하고 최고값 강조에서 빼요.
      </p>
    </div>
  );
};

const Tile: React.FC<{ label: string; value: React.ReactNode; sub?: string }> = ({ label, value, sub }) => (
  <div className="dev__tile">
    <span>{label}</span>
    <b>{value}</b>
    {sub && <small>{sub}</small>}
  </div>
);

/* ───────────────────────── 백업 ───────────────────────── */

const BackupTab: React.FC = () => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');

  const download = () => {
    const blob = new Blob([JSON.stringify(exportAll(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `taro-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    let bundle;
    try {
      bundle = JSON.parse(await file.text());
    } catch {
      setMessage('JSON 파일을 읽지 못했습니다.');
      return;
    }
    try {
      setMessage('서버에 올리는 중...');
      const n = await importAll(bundle);
      setMessage(`가져오기 완료 — 답변 ${n.readings}건, 카드 해석 ${n.overrides}건, 카드 조합 ${n.combos}건 (중복 답변은 건너뜀)`);
    } catch (e) {
      setMessage(`서버 저장 실패: ${(e as Error).message}`);
    }
  };

  return (
    <div className="dev__stats">
      <div className="dev__review">
        <h4>내보내기</h4>
        <p className="dev__muted">
          답변 기록, 보완한 카드 해석, 카드 조합 규칙은 Supabase 에 저장됩니다.
          지금 화면에 불러온 데이터를 JSON 파일로 내려받습니다.
        </p>
        <button type="button" className="dev__btn" onClick={download}>JSON 내려받기</button>
      </div>
      <div className="dev__review">
        <h4>가져오기 (서버에 합치기)</h4>
        <p className="dev__muted">
          예전에 브라우저 저장소 시절 내려받은 백업 파일도 여기서 서버로 옮길 수 있습니다.
          가져온 답변은 현재 계정 소유로 저장됩니다.
        </p>
        <input ref={fileRef} type="file" accept="application/json" />
        <div className="dev__row">
          <button type="button" className="dev__btn" onClick={() => onFile(fileRef.current?.files?.[0])}>서버에 합치기</button>
          {message && <span className="dev__saved">{message}</span>}
        </div>
      </div>
    </div>
  );
};
