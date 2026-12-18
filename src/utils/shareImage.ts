import { cardImageUrl, CARD_BY_KEY } from '../data/universalTarot';

/** SNS 공유용 결과 카드 이미지 (인스타그램 피드 4:5 비율) */
const W = 1080;
const H = 1350;
const PAD = 90;
const FONT = '"Noto Sans KR", -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

export interface ShareImageInput {
  question: string;
  /** 예: "💕 연애" */
  categoryLabel: string;
  cards: { key: string; position: string }[];
  /** 한 줄 요약 */
  headline: string;
  /** 하단에 적을 앱 주소 (생략하면 현재 호스트) */
  siteLabel?: string;
}

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`이미지를 불러오지 못했어요: ${src}`));
    img.src = src;
  });

/** 한글은 띄어쓰기가 없어도 줄을 바꿔야 해서 글자 단위로 자르되, 가능하면 공백에서 끊음 */
const wrapText = (ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number) => {
  const lines: string[] = [];
  let line = '';
  for (const ch of Array.from(text.replace(/\s+/g, ' ').trim())) {
    if (ctx.measureText(line + ch).width <= maxWidth) {
      line += ch;
      continue;
    }
    // 줄 뒤쪽 절반 안에 공백이 있으면 단어가 잘리지 않게 거기서 끊음
    const sp = line.lastIndexOf(' ');
    if (sp > line.length * 0.5) {
      lines.push(line.slice(0, sp));
      line = line.slice(sp + 1) + ch;
    } else {
      lines.push(line);
      line = ch === ' ' ? '' : ch;
    }
  }
  if (line) lines.push(line);

  if (lines.length > maxLines) {
    lines.length = maxLines;
    let last = lines[maxLines - 1];
    while (last && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
    lines[maxLines - 1] = `${last.trimEnd()}…`;
  }
  return lines;
};

const roundRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

/** 질문 + 뽑은 카드 + 한 줄 요약을 PNG 로 그림 */
export const renderShareImage = async (input: ShareImageInput): Promise<Blob> => {
  // 웹폰트가 아직 안 받아졌으면 기본 글꼴로 그려지므로 먼저 불러옴
  if (document.fonts) {
    await Promise.all([
      document.fonts.load(`400 40px ${FONT}`),
      document.fonts.load(`600 40px ${FONT}`),
    ]).catch(() => undefined);
  }
  const images = await Promise.all(input.cards.map((c) => loadImage(cardImageUrl(c.key))));

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('이 브라우저에서는 이미지를 만들 수 없어요.');

  // 배경
  const bg = ctx.createLinearGradient(0, 0, W * 0.4, H);
  bg.addColorStop(0, '#FFF8F0');
  bg.addColorStop(0.55, '#FFE9F0');
  bg.addColorStop(1, '#F3DDF0');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 안쪽 테두리
  ctx.strokeStyle = 'rgba(192, 77, 130, 0.25)';
  ctx.lineWidth = 3;
  roundRect(ctx, 36, 36, W - 72, H - 72, 36);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';

  // 상단: 카테고리
  let y = PAD + 50;
  ctx.fillStyle = '#c04d82';
  ctx.font = `600 34px ${FONT}`;
  ctx.fillText(`✦  ${input.categoryLabel}  ✦`, W / 2, y);

  // 질문 (최대 3줄)
  y += 80;
  ctx.fillStyle = '#8a3f63';
  ctx.font = `500 46px ${FONT}`;
  const qLines = wrapText(ctx, `“${input.question}”`, W - PAD * 2, 3);
  qLines.forEach((l, i) => ctx.fillText(l, W / 2, y + i * 64));
  y += (qLines.length - 1) * 64 + 60;

  // 카드: 1장이면 크게, 3장이면 나란히
  const n = images.length;
  const gap = 44;
  const cardW = Math.min(n === 1 ? 340 : 270, (W - PAD * 2 - gap * (n - 1)) / n);
  const cardH = cardW * 1.5;
  const totalW = cardW * n + gap * (n - 1);
  const startX = (W - totalW) / 2;
  images.forEach((img, i) => {
    const x = startX + i * (cardW + gap);
    ctx.save();
    ctx.shadowColor = 'rgba(178, 65, 111, 0.28)';
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 12;
    roundRect(ctx, x, y, cardW, cardH, 18);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRect(ctx, x, y, cardW, cardH, 18);
    ctx.clip();
    ctx.drawImage(img, x, y, cardW, cardH);
    ctx.restore();

    const card = input.cards[i];
    ctx.fillStyle = '#c04d82';
    ctx.font = `600 30px ${FONT}`;
    ctx.fillText(card.position, x + cardW / 2, y + cardH + 52);
    ctx.fillStyle = '#6B6B6B';
    ctx.font = `400 28px ${FONT}`;
    const name = CARD_BY_KEY[card.key]?.nameKo ?? card.key;
    ctx.fillText(wrapText(ctx, name, cardW + gap - 8, 1)[0], x + cardW / 2, y + cardH + 94);
  });
  y += cardH + 94;

  // 한 줄 요약 (최대 3줄), 남은 공간의 가운데에
  ctx.font = `600 44px ${FONT}`;
  const hLines = wrapText(ctx, input.headline, W - PAD * 2 - 40, 3);
  const footerY = H - PAD + 10;
  const blockH = hLines.length * 62;
  const hTop = y + (footerY - 60 - y - blockH) / 2;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
  roundRect(ctx, PAD - 10, hTop - 40, W - PAD * 2 + 20, blockH + 50, 28);
  ctx.fill();
  ctx.fillStyle = '#b2416f';
  hLines.forEach((l, i) => ctx.fillText(l, W / 2, hTop + 30 + i * 62));

  // 하단: 앱 이름
  ctx.fillStyle = '#a0708a';
  ctx.font = `500 28px ${FONT}`;
  const site = input.siteLabel ?? window.location.host;
  ctx.fillText(`🔮 Tarot Flow${site ? `  ·  ${site}` : ''}`, W / 2, footerY);

  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('이미지 변환에 실패했어요.'))), 'image/png')
  );
};

/** 모바일은 공유 시트(인스타·카카오톡 등), 지원하지 않으면 false */
export const canShareImageFile = (file: File) =>
  typeof navigator !== 'undefined' && !!navigator.canShare && navigator.canShare({ files: [file] });

export const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};
