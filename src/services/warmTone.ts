/**
 * 타로 풀이를 '친근하게 위로하는 말투(해요체)'로 바꾸는 도우미.
 *
 * - softenTone : 문서·개발자 보완 해석의 '~입니다/~합니다' 를 '~이에요/~해요' 로 바꿈
 *                (원문 데이터는 그대로 두고, 화면에 나가는 문장만 바꿉니다)
 * - josa       : 받침에 따라 을/를, 이/가, 은/는, 와/과, 이에요/예요 를 고름
 * - pickBy     : 같은 카드면 늘 같은 문장을 고르도록 키 기반으로 선택
 */

const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;

/** 마지막 글자에 받침이 있는지 (한글이 아니면 숫자·영문 발음을 대충 따름) */
export function hasBatchim(word: string): boolean {
  const ch = word.trim().replace(/[\s'"’”)\]]+$/, '').slice(-1);
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  if (code >= HANGUL_START && code <= HANGUL_END) return (code - HANGUL_START) % 28 !== 0;
  // 숫자: 0(영) 1(일) 3(삼) 6(육) 7(칠) 8(팔) 은 받침 있음
  if (/[0-9]/.test(ch)) return '013678'.includes(ch);
  return false;
}

type JosaPair = '을/를' | '이/가' | '은/는' | '와/과' | '이에요/예요' | '이라는/라는' | '으로/로';

/** 단어 + 알맞은 조사 */
export function josa(word: string, pair: JosaPair): string {
  const [withBatchim, without] = pair.split('/');
  if (pair === '으로/로') {
    // ㄹ 받침은 '로'
    const code = word.trim().slice(-1).charCodeAt(0);
    const isRieul = code >= HANGUL_START && code <= HANGUL_END && (code - HANGUL_START) % 28 === 8;
    return word + (hasBatchim(word) && !isRieul ? withBatchim : without);
  }
  return word + (hasBatchim(word) ? withBatchim : without);
}

/** 같은 입력이면 늘 같은 항목을 고름 (풀이가 새로고침마다 바뀌지 않도록) */
export function pickBy<T>(seed: string, items: T[]): T {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return items[h % items.length];
}

/** 불규칙 활용이 있는 '~ㅂ니다' 끝말 → 해요체 (긴 것부터 검사) */
const IRREGULAR: [RegExp, string][] = [
  [/어렵습니다/g, '어려워요'],
  [/쉽습니다/g, '쉬워요'],
  [/아픕니다/g, '아파요'],
  [/큽니다/g, '커요'],
  [/바쁩니다/g, '바빠요'],
  [/느낍니다/g, '느껴요'],
  [/생깁니다/g, '생겨요'],
  [/풀립니다/g, '풀려요'],
  [/어집니다/g, '어져요'],
  [/옵니다/g, '와요'],
  [/줍니다/g, '줘요'],
  [/봅니다/g, '봐요'],
  [/됩니다/g, '돼요'],
  [/납니다/g, '나요'],
  [/갑니다/g, '가요'],
  [/섭니다/g, '서요'],
  [/칩니다/g, '쳐요'],
  [/깁니다/g, '겨요'],
  [/립니다/g, '려요'],
  [/집니다/g, '져요'],
  [/습니다/g, '어요'], // 있습니다→있어요, 없습니다→없어요, 않습니다→않아요(아래에서 보정)
];

/** '~어요' 로 바꾼 뒤 모음조화가 어색한 경우 보정 */
const VOWEL_FIX: [RegExp, string][] = [
  [/않어요/g, '않아요'],
  [/많어요/g, '많아요'],
  [/좋어요/g, '좋아요'],
  [/닿어요/g, '닿아요'],
  [/낮어요/g, '낮아요'],
  [/작어요/g, '작아요'],
  [/얇어요/g, '얇아요'],
  [/받어요/g, '받아요'],
  [/잡어요/g, '잡아요'],
  [/남어요/g, '남아요'],
  [/살어요/g, '살아요'],
];

/** 문장 끝 '~입니다' → '~이에요/예요' (받침에 따라) */
function replaceIpnida(text: string): string {
  return text.replace(/(\S)입니다/g, (_, prev: string) => `${prev}${hasBatchim(prev) ? '이에요' : '예요'}`);
}

/** 명사로 끝나는 문장 조각("시작 단계.")에 '이에요/예요' 를 붙여 말하듯 만듦 */
function finishNounSentence(sentence: string): string {
  const trimmed = sentence.trim();
  if (!trimmed) return sentence;
  const body = trimmed.replace(/[.。]$/, '');
  // 이미 말끝이 있는 문장(요/다/까/죠/세요 등)이나 따옴표·괄호로 끝나면 그대로
  if (/(요|다|까|죠|네|나|자|라|군|지|세요|[!?…~)”’"'])$/.test(body)) return trimmed;
  const last = body.slice(-1);
  const code = last.charCodeAt(0);
  if (!(code >= HANGUL_START && code <= HANGUL_END)) return trimmed;
  return `${body}${hasBatchim(body) ? '이에요' : '예요'}.`;
}

/** 격식체 해석 문장을 해요체로 */
export function softenTone(text: string): string {
  let out = text;
  out = replaceIpnida(out);
  out = out.replace(/합니다/g, '해요');
  for (const [re, to] of IRREGULAR) out = out.replace(re, to);
  for (const [re, to] of VOWEL_FIX) out = out.replace(re, to);
  // '~하십시오' 같은 명령형도 부드럽게
  out = out.replace(/하십시오/g, '해 보세요');
  // 문장 단위로 명사형 끝맺음 보정
  return out
    .split(/(?<=[.!?])\s+/)
    .map(finishNounSentence)
    .join(' ');
}
