import React, { useCallback, useEffect, useRef, useState } from 'react';
import './CardFan.css';
import { TarotCardFaces } from '../TarotCard/TarotCard';
import { TarotCard } from '../../constants/tarotCards';

interface CardFanProps {
  /** 섞인 덱 (순서대로 부채에 놓임) */
  cards: TarotCard[];
  /** 고른 순서대로의 카드 */
  picked: TarotCard[];
  /** 고를 카드의 자리 이름 (개수 = 고를 장수) */
  labels: string[];
  onPick: (card: TarotCard) => void;
  /** false 면 섞지 않고 한 더미로 기다림 */
  started?: boolean;
}

/** stack: 한 더미 · cut: 반으로 나눔 · spread: 부채로 펼침 */
type Stage = 'stack' | 'cut' | 'spread';

/** 섞고 펼치는 순서 [시작 시각(ms), 단계] */
const TIMELINE: [number, Stage][] = [[80, 'cut'], [320, 'stack'], [560, 'cut'], [800, 'stack'], [1060, 'spread']];
const READY_AT = 2300;
/** 이보다 많이 움직이면 누르기가 아니라 끌기 */
const DRAG_THRESHOLD = 6;

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * 덱 전체를 큰 바퀴에 둘러 놓고 위쪽만 부채처럼 보여 줍니다.
 * 끌기 · 화살표 버튼 · 방향키로 돌리고, 돌릴 때는 카드가 아니라 바퀴 하나만 움직입니다.
 * 새로 섞으려면 key 를 바꿔 다시 만드세요.
 */
export const CardFan: React.FC<CardFanProps> = ({ cards, picked, labels, onPick, started = true }) => {
  const viewRef = useRef<HTMLDivElement>(null);
  const wheelRef = useRef<HTMLDivElement>(null);
  const turn = useRef(0);
  const drag = useRef<{ id: number; x: number; turn: number; moved: boolean; lastX: number; lastT: number; speed: number } | null>(null);
  const [stage, setStage] = useState<Stage>('stack');
  const [ready, setReady] = useState(false);
  /** Tab 으로 들어왔을 때 초점을 받을 카드 (방향키로 이동) */
  const [active, setActive] = useState(Math.floor(cards.length / 2));

  const step = 360 / cards.length;
  const angleOf = useCallback((i: number) => (i - Math.floor(cards.length / 2)) * step, [cards.length, step]);
  const complete = picked.length >= labels.length;

  useEffect(() => {
    if (!started) return;
    if (reducedMotion()) {
      setStage('spread');
      setReady(true);
      return;
    }
    const timers = TIMELINE.map(([at, next]) => window.setTimeout(() => setStage(next), at));
    timers.push(window.setTimeout(() => setReady(true), READY_AT));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [started]);

  const rotateTo = useCallback((degrees: number, ms: number) => {
    turn.current = degrees;
    const wheel = wheelRef.current;
    if (!wheel) return;
    wheel.style.transition = ms && !reducedMotion() ? `transform ${ms}ms cubic-bezier(0.22, 1, 0.36, 1)` : 'none';
    wheel.style.transform = `rotate(${degrees}deg)`;
  }, []);

  /** 지금 가운데에 있는 카드 */
  const centered = () => {
    const i = Math.round(-turn.current / step) + Math.floor(cards.length / 2);
    return ((i % cards.length) + cards.length) % cards.length;
  };

  const rotateBy = (degrees: number, ms: number) => {
    rotateTo(turn.current + degrees, ms);
    setActive(centered());
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!ready || e.button !== 0) return;
    drag.current = {
      id: e.pointerId, x: e.clientX, turn: turn.current, moved: false, lastX: e.clientX, lastT: e.timeStamp, speed: 0,
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || !viewRef.current) return;
    if (!d.moved) {
      if (Math.abs(e.clientX - d.x) < DRAG_THRESHOLD) return;
      d.moved = true;
      // 끌기로 확정되면 포인터를 부채가 가져가, 손을 뗄 때 카드가 눌리지 않게 함
      viewRef.current.setPointerCapture(e.pointerId);
    }
    const radius = parseFloat(getComputedStyle(viewRef.current).getPropertyValue('--fan-radius'));
    const toDegrees = 180 / (Math.PI * radius);
    const dt = e.timeStamp - d.lastT;
    if (dt > 0) d.speed = ((e.clientX - d.lastX) * toDegrees) / dt;
    d.lastX = e.clientX;
    d.lastT = e.timeStamp;
    rotateTo(d.turn + (e.clientX - d.x) * toDegrees, 0);
  };

  const onPointerEnd = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.moved) return;
    // 멈췄다 놓으면 그대로, 튕기듯 놓으면 조금 더 돌아감
    const flick = e.timeStamp - d.lastT < 60 ? Math.max(-35, Math.min(35, d.speed * 180)) : 0;
    rotateBy(flick, 700);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const move = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!move || !ready) return;
    e.preventDefault();
    const next = (active + move + cards.length) % cards.length;
    setActive(next);
    wheelRef.current?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus({ preventScroll: true });
  };

  /** 키보드 초점이 간 카드를 가운데로 (가까운 방향으로 회전) */
  const onCardFocus = (e: React.FocusEvent<HTMLButtonElement>, i: number) => {
    if (!e.currentTarget.matches(':focus-visible')) return;
    const delta = -angleOf(i) - turn.current;
    rotateTo(turn.current + delta - 360 * Math.round(delta / 360), 300);
  };

  return (
    <div className="card-fan">
      <ol className="card-fan__slots" aria-label="고른 카드">
        {labels.map((label, i) => (
          <li key={label} className={`card-fan__slot ${picked[i] ? 'card-fan__slot--filled' : ''}`}>
            <div>{picked[i] && <img src={picked[i].imageUrl} alt={picked[i].nameKo} draggable={false} />}</div>
            <span>{label}</span>
          </li>
        ))}
      </ol>

      <div
        ref={viewRef}
        className={`card-fan__view card-fan__view--${stage} ${ready ? 'card-fan__view--ready' : ''} ${
          complete ? 'card-fan__view--complete' : ''
        }`}
        role="group"
        aria-label={`카드 ${cards.length}장. 좌우 방향키로 돌리고 엔터로 고르세요`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onKeyDown={onKeyDown}
      >
        <div ref={wheelRef} className="card-fan__wheel">
          {cards.map((card, i) => {
            const isPicked = picked.some((c) => c.id === card.id);
            return (
              <button
                key={card.id}
                type="button"
                className={`card-fan__card ${isPicked ? 'card-fan__card--picked tarot-card--flipped' : ''}`}
                style={{
                  '--angle': `${angleOf(i)}deg`,
                  '--delay': `${Math.abs(i - Math.floor(cards.length / 2)) * 13}ms`,
                  '--cut': i % 2 ? 1 : -1,
                  '--pile': `${i * 0.12}px`,
                } as React.CSSProperties}
                tabIndex={i === active ? 0 : -1}
                aria-label={isPicked ? card.nameKo : `${i + 1}번째 카드`}
                aria-pressed={isPicked}
                aria-disabled={!ready || (complete && !isPicked)}
                onFocus={(e) => onCardFocus(e, i)}
                onClick={() => ready && (isPicked || !complete) && onPick(card)}
              >
                <TarotCardFaces card={card} isFlipped={isPicked} />
              </button>
            );
          })}
        </div>
      </div>

      <div className={`card-fan__controls ${ready ? 'card-fan__controls--ready' : ''}`}>
        <button type="button" aria-label="왼쪽 카드 보기" disabled={!ready} onClick={() => rotateBy(step * 6, 500)}>‹</button>
        <span>좌우로 돌려 {cards.length}장 중에 골라 보세요</span>
        <button type="button" aria-label="오른쪽 카드 보기" disabled={!ready} onClick={() => rotateBy(-step * 6, 500)}>›</button>
      </div>
    </div>
  );
};
