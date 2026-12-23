/**
 * 오늘의 타로 하루 1회 제한 (한국 시간 자정 기준).
 *
 * 제한은 서버(005 마이그레이션의 RPC)가 판단합니다. 브라우저 저장소는 두 가지에만 씁니다.
 * - 기기 ID    : 비로그인 사용자가 로그인했다 로그아웃하면 새 익명 계정이 되므로 같은 기기인지 확인
 * - 오늘 뽑은 카드 : 서버에 연결할 수 없을 때의 대비책
 */
import { supabase } from '../lib/supabase';

const DEVICE_KEY = 'tarot-device-id';
const DRAW_KEY = 'tarot-today-draw';

export interface DailyDraw {
  /** 한국 시간 기준 날짜 (YYYY-MM-DD) */
  date: string;
  isAdmin: boolean;
  /** 오늘 뽑은 카드 key 3개. 아직 뽑지 않았으면 null */
  cards: string[] | null;
}

/** 한국 시간 기준 오늘 (YYYY-MM-DD) */
export const kstToday = (now: number = Date.now()): string =>
  new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

const readLocal = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null; // 저장소가 막힌 브라우저
  }
};

const writeLocal = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 저장소가 막혀 있으면 계정 기준 제한만 적용됨
  }
};

const uuid = (): string => {
  const b = window.crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] % 16) + 0x40;
  b[8] = (b[8] % 64) + 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
};

const deviceId = (): string => {
  const saved = readLocal(DEVICE_KEY);
  if (saved && /^[0-9a-f-]{36}$/.test(saved)) return saved;
  const created = uuid();
  writeLocal(DEVICE_KEY, created);
  return created;
};

const localDraw = (): DailyDraw => {
  const date = kstToday();
  try {
    const saved = JSON.parse(readLocal(DRAW_KEY) ?? 'null');
    if (saved?.date === date && Array.isArray(saved.cards)) return { date, isAdmin: false, cards: saved.cards };
  } catch {
    // 형식이 깨진 값은 무시
  }
  return { date, isAdmin: false, cards: null };
};

const remember = (draw: DailyDraw) => {
  if (!draw.isAdmin && draw.cards) {
    writeLocal(DRAW_KEY, JSON.stringify({ date: draw.date, cards: draw.cards }));
  }
};

/** 오늘 이미 뽑았는지 확인 */
export async function loadTodayDraw(): Promise<DailyDraw> {
  const { data, error } = await supabase.rpc('tarot_today_draw', { p_device: deviceId() });
  if (error) {
    console.warn('[supabase] 오늘의 타로 확인 실패, 이 기기의 기록으로 대신합니다:', error.message);
    return localDraw();
  }
  remember(data as DailyDraw);
  return data as DailyDraw;
}

/** 고른 카드 3장을 확정. 오늘 이미 뽑았다면 처음 뽑은 카드가 돌아옵니다. */
export async function drawToday(cards: string[]): Promise<DailyDraw> {
  const { data, error } = await supabase.rpc('tarot_draw_today', { p_cards: cards, p_device: deviceId() });
  let draw = data as DailyDraw;
  if (error) {
    console.warn('[supabase] 오늘의 타로 기록 실패, 이 기기에만 기록합니다:', error.message);
    const local = localDraw();
    draw = { ...local, cards: local.cards ?? cards };
  }
  remember(draw);
  return draw;
}
