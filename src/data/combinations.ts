/**
 * 카드 조합 규칙 — 두 카드가 한 리딩에 함께 나올 때의 해석.
 *
 * - DOC_COMBOS : 타로문서 메모에서 옮긴 기본 규칙
 *     죽음(13) 메모 '1+3=4(새로운 구조)'      → 죽음 + 황제(4)
 *     악마(15) 메모 '1+5=6 연인들(…)'         → 악마 + 연인들(6)
 *   (13 → 1+3 = 4, 15 → 1+5 = 6 처럼 두 자리 메이저 번호의 숫자를 더해 이어지는 카드)
 * - 개발자 모드에서 추가/수정한 규칙은 Supabase(tarot_card_combos)에 저장되고,
 *   resolveCombos 가 문서 규칙 위에 덮어씁니다.
 */
import { CARD_BY_KEY, MAJOR_CARDS } from './universalTarot';

export interface CardCombo {
  /** 정렬된 두 카드 키를 '+' 로 이은 값 (예: m13+m4) */
  id: string;
  cards: [string, string];
  meaning: string;
  /** 문서 원문 메모 (문서 규칙일 때) */
  docNote?: string;
  /** doc: 문서 그대로 / edited: 문서 규칙을 수정 / custom: 개발자가 추가 */
  source: 'doc' | 'edited' | 'custom';
}

/** 서버에 저장되는 개발자 수정분 */
export interface ComboOverride {
  cards: [string, string];
  meaning: string;
  /** 문서 규칙을 끄기 위한 표시 (custom 규칙은 그냥 삭제) */
  disabled?: boolean;
  updatedAt: number;
}

export type ComboOverrides = Record<string, ComboOverride>;

/** 순서와 상관없이 같은 두 카드는 같은 키 */
export const comboKey = (a: string, b: string): string => [a, b].sort().join('+');

export const sortPair = (a: string, b: string): [string, string] =>
  [a, b].sort() as [string, string];

const doc = (a: string, b: string, docNote: string, meaning: string): CardCombo => ({
  id: comboKey(a, b),
  cards: sortPair(a, b),
  meaning,
  docNote,
  source: 'doc',
});

export const DOC_COMBOS: CardCombo[] = [
  doc('m13', 'm4', '1+3=4(새로운 구조)',
    '죽음(13)의 숫자를 더하면 1+3=4, 황제가 됩니다. 정리와 끝(죽음) 뒤에 새로운 구조와 질서(황제)가 세워지는 흐름 — 비워 낸 자리에 단단한 토대를 다시 세우는 때입니다.'),
  doc('m15', 'm6', '1+5=6 연인들(연인들을 구속, 타락한 연인들) 타락한 유혹',
    '악마(15)의 숫자를 더하면 1+5=6, 연인들이 됩니다. 함께 나오면 연인들을 구속하는 관계, 타락한 유혹을 뜻합니다 — 끌림이 집착이나 구속으로 바뀌지 않았는지 살펴보세요.'),
];

const DOC_BY_ID = Object.fromEntries(DOC_COMBOS.map((c) => [c.id, c])) as Record<string, CardCombo>;

export const isDocCombo = (id: string) => id in DOC_BY_ID;
export const docCombo = (id: string): CardCombo | undefined => DOC_BY_ID[id];

/** 문서 규칙 + 개발자 수정분 → 실제로 쓰는 규칙 목록 */
export function resolveCombos(overrides: ComboOverrides): CardCombo[] {
  const result: CardCombo[] = [];
  DOC_COMBOS.forEach((d) => {
    const o = overrides[d.id];
    if (!o) result.push(d);
    else if (!o.disabled && o.meaning.trim()) result.push({ ...d, meaning: o.meaning, source: 'edited' });
  });
  Object.entries(overrides).forEach(([id, o]) => {
    if (DOC_BY_ID[id] || o.disabled || !o.meaning.trim()) return;
    if (!CARD_BY_KEY[o.cards[0]] || !CARD_BY_KEY[o.cards[1]]) return;
    result.push({ id, cards: sortPair(o.cards[0], o.cards[1]), meaning: o.meaning, source: 'custom' });
  });
  return result;
}

/**
 * 문서의 'n → 각 자리 숫자의 합' 관계를 메이저 10~21 전체에 적용한 조합 후보.
 * (예: 16 탑 → 1+6=7 전차) 개발자 모드에서 해석을 채워 규칙으로 만들 수 있습니다.
 */
export const REDUCTION_SUGGESTIONS: { cards: [string, string]; label: string }[] = MAJOR_CARDS
  .filter((c) => c.number >= 10)
  .map((c) => {
    const digits = String(c.number).split('').map(Number);
    const sum = digits.reduce((s, n) => s + n, 0);
    const target = MAJOR_CARDS.find((m) => m.number === sum)!;
    return {
      cards: sortPair(c.key, target.key),
      label: `${c.nameKo}(${c.number}) → ${digits.join('+')}=${sum} ${target.nameKo}`,
    };
  });
