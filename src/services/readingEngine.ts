/**
 * 규칙 기반 타로 해석 엔진.
 *
 * 답변 = (자리별 카드 해석) + (전체 흐름 분석) + (조언)
 * - 카드 해석 우선순위: 개발자 보완(카테고리별) → 개발자 보완(요약) → 문서 요약
 * - 문서 메모(notes) 중 질문 카테고리와 관련된 줄을 골라 근거로 붙임
 * - 전체 흐름: 메이저 비율, 4원소 분포, 슈트/숫자 반복, 인물 카드
 *
 * 나중에 LLM(예: Claude API)으로 바꾸더라도, 이 엔진이 만든 근거(sections)를
 * 프롬프트 재료로 그대로 쓸 수 있도록 구조를 나눠 두었습니다.
 */
import { CARD_BY_KEY, CardData, Element, Suit } from '../data/universalTarot';
import {
  CATEGORY_BY_ID, CategoryId, ELEMENTS, NUMBERS, SPREAD_BY_ID, SpreadId, SUITS,
} from '../data/knowledge';
import { CardCombo, comboKey } from '../data/combinations';
import { CardSection, ComboHit, DrawnCard, Overrides, ReadingResult } from './storage';
import { hasBatchim, josa, pickBy, softenTone } from './warmTone';

/** v2: 카드 조합 규칙(combos) 추가 · v3: 친근하게 위로하는 풀이 말투 */
export const ENGINE_VERSION = 3;

/** 자리별 여는 말 — 옆에서 카드를 함께 펼쳐 보는 느낌으로 */
const POSITION_LEAD: Record<string, string> = {
  '핵심 메시지': '지금 당신에게 꼭 들려주고 싶은 이야기예요. ',
  '과거': '먼저 지나온 시간부터 같이 볼게요. ',
  '현재': '이번엔 지금 당신이 서 있는 자리예요. ',
  '미래': '앞으로 펼쳐질 흐름도 살짝 엿볼게요. ',
  '상황': '먼저 지금 상황을 차분히 들여다볼게요. ',
  '조언': '카드가 조심스럽게 건네는 조언이에요. ',
  '결과': '그 조언을 따라가 보면 이런 모습이 기다리고 있어요. ',
};

type Tone = 'good' | 'hard' | 'neutral';

/** 카드 톤 × 자리 시점에 맞춘 공감·위로 한마디 */
const EMPATHY: Record<'past' | 'now' | 'future', Record<Tone, string[]>> = {
  past: {
    hard: [
      '그동안 마음고생이 많았을 것 같아요. 그 시간을 버텨 낸 것만으로도 정말 대단해요.',
      '쉽지 않은 시간을 지나왔네요. 그때의 당신도 할 수 있는 만큼 최선을 다했던 거예요.',
    ],
    good: [
      '그때 쌓아 둔 좋은 기운이 지금의 당신을 든든하게 받쳐 주고 있어요.',
      '그 시간 속에서 당신은 생각보다 많은 걸 해냈어요.',
    ],
    neutral: [
      '그 시간들이 모여 지금의 당신을 만들었어요. 하나도 헛된 건 없었어요.',
      '그때의 선택들이 지금으로 이어지고 있어요. 스스로를 너무 탓하지 않아도 돼요.',
    ],
  },
  now: {
    hard: [
      '요즘 마음이 많이 무거웠죠? 지금 힘든 건 당신이 약해서가 아니라, 그만큼 애쓰고 있다는 뜻이에요.',
      '혼자 견디느라 지쳤을 것 같아요. 잠깐 쉬어 가도 괜찮아요. 카드도 당신 편이에요.',
    ],
    good: [
      '지금 당신 곁에 좋은 기운이 머물러 있어요. 이 순간을 마음껏 누려도 괜찮아요.',
      '스스로를 조금 더 믿어 봐도 좋아요. 당신은 이미 잘하고 있어요.',
    ],
    neutral: [
      '아직 마음이 정해지지 않아도 괜찮아요. 천천히 내 마음의 소리를 들어 보세요.',
      '어느 쪽으로 흘러갈지는 당신이 고를 수 있어요. 서두르지 않아도 돼요.',
    ],
  },
  future: {
    hard: [
      '걱정이 될 수 있지만, 미리 알았으니 오히려 다행이에요. 천천히 대비하면 충분히 지나갈 수 있어요.',
      '조금 흔들리는 시기가 올 수 있어도 괜찮아요. 비가 그치면 땅은 더 단단해지니까요.',
    ],
    good: [
      '기대해도 좋아요. 지금처럼만 걸어가면 반가운 소식이 찾아올 거예요.',
      '당신이 들인 마음이 예쁜 결실로 돌아올 거예요.',
    ],
    neutral: [
      '정해진 미래는 없어요. 지금의 작은 선택들이 앞으로를 바꿔 갈 거예요.',
      '어떤 모습이 되든, 당신은 그 안에서 자기만의 길을 찾아낼 사람이에요.',
    ],
  },
};

const POSITION_TIME: Record<string, 'past' | 'now' | 'future'> = {
  '과거': 'past',
  '현재': 'now',
  '상황': 'now',
  '핵심 메시지': 'now',
  '조언': 'now',
  '미래': 'future',
  '결과': 'future',
};

const toneOf = (key: string): Tone => {
  const t = TONE_SCORE[key] ?? 0;
  return t > 0 ? 'good' : t < 0 ? 'hard' : 'neutral';
};

const empathyFor = (card: CardData, position: string, category: CategoryId) =>
  pickBy(`${card.key}|${position}|${category}`, EMPATHY[POSITION_TIME[position] ?? 'now'][toneOf(card.key)]);

/** 문서 해석을 바탕으로 한 카드의 기본 톤 (+1 긍정, -1 주의, 0 중립/변화) */
const TONE_SCORE: Record<string, number> = {
  m1: 1, m3: 1, m5: 1, m6: 1, m8: 1, m10: 1, m17: 1, m19: 1, m20: 1, m21: 1,
  m12: -1, m15: -1, m16: -1, m18: -1,
  w1: 1, w4: 1, w6: 1, w8: 1, w3: -1, w5: -1, w7: -1, w9: -1, w10: -1,
  c1: 1, c2: 1, c6: 1, c9: 1, c10: 1, c4: -1, c5: -1, c7: -1, c8: -1, ckn: -1,
  s6: 1, sk: 1, s2: -1, s3: -1, s4: -1, s5: -1, s7: -1, s8: -1, s9: -1, s10: -1,
  d3: 1, d6: 1, d8: 1, d9: 1, d10: 1, dk: 1, d4: -1, d5: -1, d7: -1,
};

const ADVICE_MARKERS = ['필요', '해야', '하세요', '말자', '주의', '다스려야', '직시'];

const pickNotes = (card: CardData, terms: string[], limit: number) => {
  if (terms.length === 0) return [];
  return card.notes
    .filter((line) => terms.some((t) => line.includes(t)) && !line.includes('연예인'))
    .slice(0, limit);
};

function buildSection(
  card: CardData,
  position: string,
  category: CategoryId,
  overrides: Overrides
): CardSection {
  const cat = CATEGORY_BY_ID[category];
  const ov = overrides[card.key];
  const lead = POSITION_LEAD[position] ?? '';
  const title = `${card.nameKo} · ${card.name}`;

  const empathy = empathyFor(card, position, category);
  const intro = `${lead}${josa(card.nameKo, '이/가')} 나왔어요. `;

  const custom = ov?.byCategory?.[category];
  if (custom) {
    return {
      position, cardKey: card.key, title,
      body: `${intro}${softenTone(custom)} ${empathy}`,
      source: 'override',
    };
  }

  const summary = softenTone(ov?.summary ?? card.summary);
  const related = pickNotes(card, cat.terms, 2);
  let detail = '';
  if (related.length > 0) {
    detail = ` ${cat.topic} 쪽으로 보면 ‘${related.join('’, ‘')}’ 같은 이야기도 담겨 있어요.`;
  } else if (category !== 'general') {
    const words = card.keywords.slice(0, 3).join(' · ');
    detail = ` ${cat.topic}의 눈으로 보면 ‘${words}’, 이런 단어들이 떠올라요.`;
  }

  return {
    position,
    cardKey: card.key,
    title,
    body: `${intro}${summary}${detail} ${empathy}`,
    source: ov?.summary ? 'override' : 'doc',
  };
}

function analyzeOverall(cards: CardData[]): string {
  const lines: string[] = [];
  const total = cards.length;
  const majors = cards.filter((c) => c.type === 'major').length;

  if (total === 1) {
    lines.push(
      cards[0].type === 'major'
        ? '메이저 카드가 나왔어요. 내 힘만으로는 어쩔 수 없는 큰 흐름이 함께하고 있으니, 너무 혼자 다 짊어지려 하지 않아도 돼요.'
        : '마이너 카드가 나왔어요. 하루하루의 작은 선택들로 충분히 풀어 갈 수 있는 이야기예요.'
    );
  } else if (majors >= 2) {
    lines.push(`${total}장 중 메이저 카드가 ${majors}장이에요. 운명 같은 큰 흐름이 강하게 움직이고 있어서, 마음대로 안 되는 부분이 있더라도 당신 탓이 아니에요.`);
  } else if (majors === 0) {
    lines.push('모두 마이너 카드예요. 거창한 운명보다는 일상의 작은 일들로 풀려 가는 이야기라, 당신이 할 수 있는 게 많아요.');
  }

  // 4원소 분포
  const elementCount = new Map<Element, number>();
  cards.forEach((c) => c.element && elementCount.set(c.element, (elementCount.get(c.element) ?? 0) + 1));
  const sorted = Array.from(elementCount.entries()).sort((a, b) => b[1] - a[1]);
  if (sorted.length > 0 && sorted[0][1] >= 2) {
    const [el] = sorted[0];
    lines.push(`${ELEMENTS[el].ko}의 기운이 두드러져요. ${josa(ELEMENTS[el].temperament, '이/가')} 지금 이야기의 분위기를 이끌고 있어요.`);
  } else if (total >= 3 && sorted.length >= 3) {
    lines.push('여러 기운이 고르게 섞여 있어요. 한쪽으로 치우치지 않은, 균형 잡힌 흐름이에요.');
  }

  // 슈트 반복
  const suitCount = new Map<Suit, number>();
  cards.forEach((c) => c.suit && suitCount.set(c.suit, (suitCount.get(c.suit) ?? 0) + 1));
  suitCount.forEach((n, suit) => {
    if (n >= 2) {
      const theme = SUITS[suit].theme.split(',').slice(0, 3).map((t) => t.trim()).join(', ');
      lines.push(`${SUITS[suit].ko} 카드가 ${n}장이나 나왔어요. ‘${theme}’ 같은 주제가 요즘 당신 곁을 자주 맴돌고 있나 봐요.`);
    }
  });

  // 숫자 반복 (Ace~10)
  const numberCount = new Map<number, number>();
  cards.forEach((c) => c.type === 'minor' && c.number <= 10 && numberCount.set(c.number, (numberCount.get(c.number) ?? 0) + 1));
  numberCount.forEach((n, num) => {
    if (n >= 2) lines.push(`숫자 ${josa(String(num), '이/가')} ${n}번이나 보여요. ‘${NUMBERS[num]}’의 의미가 겹쳐 있어요.`);
  });

  // 인물 카드
  const courts = cards.filter((c) => c.type === 'minor' && c.number > 10);
  if (courts.length > 0) {
    lines.push(`인물 카드(${courts.map((c) => c.nameKo).join(', ')})도 보여요. 누군가의 마음이나 태도가 이 이야기에 영향을 주고 있으니, 주변 사람을 한 번 떠올려 보세요.`);
  }

  // 전체 톤
  const score = cards.reduce((sum, c) => sum + (TONE_SCORE[c.key] ?? 0), 0);
  if (score >= Math.max(1, Math.ceil(total / 2))) lines.push('전체적으로 따뜻하고 좋은 기운이 감싸고 있어요. 마음 놓고 한 걸음 내디뎌도 괜찮아요.');
  else if (score <= -Math.max(1, Math.ceil(total / 2))) lines.push('지금은 조금 조심스럽게 걸어야 하는 흐름이에요. 그래도 카드가 미리 알려 줬으니, 우리는 충분히 준비할 수 있어요.');
  else if (total > 1) lines.push('좋은 기운과 조심할 부분이 함께 있어요. 결국 어떤 쪽으로 갈지는 당신이 고를 수 있다는 뜻이에요.');

  return lines.join(' ');
}

/** 문서 메모 조각을 말로 건네기 좋게 다듬음 (괄호 설명 제거, '~해야함' → '~해야 해요') */
const tidyNote = (line: string) =>
  line
    .replace(/\([^)]*\)/g, '')
    .replace(/야\s?함$/, '야 해요')
    .replace(/[.。]$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

function buildAdvice(cards: CardData[], spread: SpreadId): string {
  // 조언 자리 카드 → 마지막 카드 → 나머지 순으로 조언 문장을 찾음
  const order =
    spread === 'advice' && cards.length >= 2
      ? [cards[1], cards[cards.length - 1], ...cards]
      : [cards[cards.length - 1], ...cards];
  const seen = new Set<string>();
  const tips: string[] = [];
  for (const card of order) {
    for (const line of card.notes) {
      if (tips.length >= 2) break;
      if (!seen.has(line) && ADVICE_MARKERS.some((m) => line.includes(m))) {
        seen.add(line);
        tips.push(line.replace(/^.*?-/, '').trim());
      }
    }
  }
  const key = order[0];
  if (tips.length === 0) tips.push(key.notes[0]);
  const base = `오늘은 ‘${key.keywords[0]}’, 이 한마디를 가만히 마음에 품어 보세요.`;
  const quoted = tips.map(tidyNote);
  const whisper = quoted.length > 0
    ? ` 카드가 살며시 이런 말을 건네요. ${quoted.map((t) => `“${t}”`).join(', ')}${hasBatchim(quoted[quoted.length - 1]) ? '이라고요' : '라고요'}.`
    : '';
  const closing = pickBy(key.key, [
    '어떤 길을 고르든 당신의 마음이 가장 중요해요. 오늘도 정말 수고 많았어요.',
    '너무 애쓰지 않아도 괜찮아요. 당신은 이미 충분히 잘하고 있어요.',
    '혹시 결과가 마음 같지 않더라도, 당신의 가치는 조금도 줄어들지 않아요.',
    '오늘 밤은 스스로에게 “고생했어”라고 한마디 해 주세요. 그럴 자격이 충분해요.',
  ]);
  return `${base}${whisper} ${closing}`;
}

/** 뽑힌 카드 중 두 장씩 짝지어 조합 규칙이 있는지 찾음 (뽑힌 순서대로) */
export function findCombos(cardKeys: string[], combos: CardCombo[]): ComboHit[] {
  const byId = new Map(combos.map((c) => [c.id, c]));
  const hits: ComboHit[] = [];
  for (let i = 0; i < cardKeys.length; i++) {
    for (let j = i + 1; j < cardKeys.length; j++) {
      const rule = byId.get(comboKey(cardKeys[i], cardKeys[j]));
      if (rule) hits.push({ cards: [cardKeys[i], cardKeys[j]], text: rule.meaning, source: rule.source });
    }
  }
  return hits;
}

export const comboTitle = (hit: Pick<ComboHit, 'cards'>) =>
  hit.cards.map((k) => CARD_BY_KEY[k]?.nameKo ?? k).join(' + ');

export interface GenerateInput {
  question: string;
  category: CategoryId;
  spread: SpreadId;
  cards: DrawnCard[];
  overrides: Overrides;
  /** resolveCombos() 로 만든 실제 조합 규칙 */
  combos: CardCombo[];
}

export function generateReading({ category, spread, cards, overrides, combos }: GenerateInput): ReadingResult {
  const datas = cards.map((c) => CARD_BY_KEY[c.key]);
  const sections = cards.map((c, i) => buildSection(datas[i], c.position, category, overrides));
  const comboHits = findCombos(cards.map((c) => c.key), combos);
  const cat = CATEGORY_BY_ID[category];
  const last = datas[datas.length - 1];
  const headline =
    SPREAD_BY_ID[spread].positions.length === 1
      ? `${josa(last.nameKo, '이/가')} 전하는 말, ‘${last.keywords[0]}’`
      : `카드가 들려주는 ${cat.topic} 이야기 · ${datas.map((d) => d.keywords[0]).join(' → ')}`;

  return {
    headline,
    sections,
    ...(comboHits.length > 0 ? { combos: comboHits } : {}),
    overall: analyzeOverall(datas),
    advice: buildAdvice(datas, spread),
  };
}

/** 개발자 모드 복사/비교용 평문 */
export function readingToText(result: ReadingResult): string {
  return [
    result.headline,
    '',
    ...result.sections.map((s) => `[${s.position}] ${s.title}\n${s.body}`),
    ...(result.combos?.length
      ? ['', ...result.combos.map((c) => `[카드 조합] ${comboTitle(c)}\n${c.text}`)]
      : []),
    '',
    `[전체 흐름] ${result.overall}`,
    `[조언] ${result.advice}`,
  ].join('\n');
}
