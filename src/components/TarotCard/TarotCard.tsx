import React from 'react';
import './TarotCard.css';
import { TarotCard as TarotCardType } from '../../constants/tarotCards';

interface TarotCardProps {
  card: TarotCardType;
  isFlipped: boolean;
  isSelected: boolean;
  position: {
    x: number;
    y: number;
    angle: number;
    scale: number;
    zIndex?: number;
  };
  onClick: () => void;
  disabled?: boolean;
}

/** 카드의 뒷면과 앞면. 바깥 요소에 tarot-card--flipped 가 있으면 앞면이 보임 */
export const TarotCardFaces: React.FC<{ card: TarotCardType; isFlipped: boolean }> = ({ card, isFlipped }) => (
  <div className="tarot-card__inner">
    {/* 카드 뒷면 */}
    <div className="tarot-card__back">
      <div className="tarot-card__back-border">
        <div className="tarot-card__back-corner tarot-card__back-corner--tl"></div>
        <div className="tarot-card__back-corner tarot-card__back-corner--tr"></div>
        <div className="tarot-card__back-corner tarot-card__back-corner--bl"></div>
        <div className="tarot-card__back-corner tarot-card__back-corner--br"></div>
      </div>
      <div className="tarot-card__back-pattern">
        <div className="tarot-card__back-symbol">✦</div>
        <div className="tarot-card__back-moon tarot-card__back-moon--left">☾</div>
        <div className="tarot-card__back-moon tarot-card__back-moon--right">☽</div>
      </div>
    </div>

    {/* 카드 앞면 */}
    <div className="tarot-card__front">
      <div className="tarot-card__front-border">
        <div className="tarot-card__front-corner tarot-card__front-corner--tl"></div>
        <div className="tarot-card__front-corner tarot-card__front-corner--tr"></div>
        <div className="tarot-card__front-corner tarot-card__front-corner--bl"></div>
        <div className="tarot-card__front-corner tarot-card__front-corner--br"></div>
      </div>
      {/* 앞면이 보일 때만 이미지를 불러와 74장 동시 로딩을 피함 */}
      {isFlipped && (
        <img
          className="tarot-card__front-photo"
          src={card.imageUrl}
          alt={`${card.nameKo} (${card.name})`}
          draggable={false}
        />
      )}
    </div>
  </div>
);

/**
 * 타로 카드 컴포넌트
 * 앞면/뒷면 전환 및 Black Gold 스타일 적용
 */
export const TarotCard: React.FC<TarotCardProps> = ({
  card,
  isFlipped,
  isSelected,
  position,
  onClick,
  disabled = false,
}) => {
  return (
    <div
      className={`tarot-card ${isFlipped ? 'tarot-card--flipped' : ''} ${
        isSelected ? 'tarot-card--selected' : ''
      } ${disabled ? 'tarot-card--disabled' : ''}`}
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
        transform: `translate(-50%, -50%) rotate(${position.angle}deg) scale(${position.scale})`,
        zIndex: position.zIndex || 1,
        '--angle': `${position.angle}deg`,
        '--scale': position.scale,
      } as React.CSSProperties}
      onClick={!disabled ? onClick : undefined}
    >
      <TarotCardFaces card={card} isFlipped={isFlipped} />

      {/* 선택 표시 */}
      {isSelected && (
        <div className="tarot-card__selection-indicator">
          <span className="tarot-card__selection-number">✓</span>
        </div>
      )}
    </div>
  );
};

