import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { canShareImageFile, downloadBlob, renderShareImage, ShareImageInput } from '../../utils/shareImage';
import './ShareCard.css';

interface ShareCardProps {
  isOpen: boolean;
  onClose: () => void;
  input: ShareImageInput;
}

const FILE_NAME = 'tarot-flow.png';

/** 결과 이미지를 미리 보여 주고 SNS 공유 / 저장 */
export const ShareCard: React.FC<ShareCardProps> = ({ isOpen, onClose, input }) => {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // input 은 부모에서 매번 새 객체로 만들어지므로 내용으로 비교
  const inputKey = JSON.stringify(input);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    let url: string | null = null;
    setFile(null);
    setPreviewUrl(null);
    setError('');
    setNotice('');
    renderShareImage(JSON.parse(inputKey) as ShareImageInput)
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setFile(new File([blob], FILE_NAME, { type: 'image/png' }));
        setPreviewUrl(url);
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [isOpen, inputKey]);

  if (!isOpen) return null;

  const canShare = !!file && canShareImageFile(file);

  const handleShare = async () => {
    if (!file) return;
    try {
      await navigator.share({ files: [file], title: '나의 타로 결과', text: input.headline });
    } catch (err) {
      // 사용자가 공유 시트를 닫은 경우는 조용히 무시
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError('공유하지 못했어요. 이미지를 저장해서 올려 주세요.');
    }
  };

  const handleSave = () => {
    if (!file) return;
    downloadBlob(file, FILE_NAME);
    setNotice('이미지를 저장했어요. SNS에 올려 보세요!');
  };

  // 결과 화면은 z-index 가 낮은 쌓임 맥락 안에 있어, 메뉴바 위로 띄우려면 body 로 꺼냄
  return createPortal(
    <div className="share-card-overlay" onClick={onClose}>
      <div className="share-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="결과 이미지 공유">
        <button type="button" className="share-card__close" onClick={onClose} aria-label="닫기">
          ✕
        </button>
        <h3 className="share-card__title">결과 카드 공유하기</h3>

        <div className="share-card__preview">
          {previewUrl ? (
            <img src={previewUrl} alt="공유할 타로 결과 이미지" />
          ) : (
            !error && <p className="share-card__loading">✦ 이미지를 만드는 중...</p>
          )}
        </div>

        {error && <p className="share-card__error">{error}</p>}
        {notice && <p className="share-card__notice">{notice}</p>}

        <div className="share-card__actions">
          {canShare && (
            <button type="button" className="share-card__button share-card__button--primary" onClick={handleShare}>
              SNS로 공유하기
            </button>
          )}
          <button
            type="button"
            className={`share-card__button ${canShare ? '' : 'share-card__button--primary'}`}
            onClick={handleSave}
            disabled={!file}
          >
            이미지 저장
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
