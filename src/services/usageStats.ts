/** 관리자용 이용 통계 — 집계는 DB 함수(007 마이그레이션)가 하고, 관리자가 아니면 서버에서 거부됩니다. */
import { supabase } from '../lib/supabase';
import { CategoryId } from '../data/knowledge';

export interface DailyUsage {
  /** 한국 시간 기준 날짜 (YYYY-MM-DD) */
  date: string;
  /** 로그인 / 비로그인 이용자 수 */
  member: number;
  guest: number;
  /** 오늘의 타로 / 질문 타로 이용 수 */
  today: number;
  ask: number;
}

/** of 건 중 n 건 */
export interface Ratio {
  n: number;
  of: number;
}

export interface UsageStats {
  from: string;
  to: string;
  users: { member: number; guest: number };
  daily: DailyUsage[];
  revisit: { nextDay: Ratio; week: Ratio };
  /** prev: 바로 앞 같은 길이의 기간 */
  categories: { id: CategoryId; n: number; prev: number }[];
  satisfaction: {
    answers: number;
    responded: number;
    up: number;
    down: number;
    hit: number;
    partial: number;
    miss: number;
  };
  /** 0시~23시 이용 수 */
  hours: number[];
  pushSubscribers: number;
}

export async function loadUsageStats(days: number): Promise<UsageStats> {
  const { data, error } = await supabase.rpc('tarot_usage_stats', { p_days: days });
  if (error) throw error;
  return data as UsageStats;
}
