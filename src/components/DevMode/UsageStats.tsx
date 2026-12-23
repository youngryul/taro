import React, { useEffect, useState } from 'react';
import './UsageStats.css';
import { CATEGORY_BY_ID } from '../../data/knowledge';
import { isAdminStore, useStore } from '../../services/storage';
import { loadUsageStats, Ratio, UsageStats as Stats } from '../../services/usageStats';

const PERIODS = [7, 30, 90];
/** 이보다 적으면 비율을 믿기 어려움 */
const MIN_SAMPLE = 20;

const percent = ({ n, of }: Ratio) => (of ? `${Math.round((n / of) * 100)}%` : '-');
const sample = (of: number, unit: string) =>
  of === 0 ? '아직 데이터 없음' : `${unit} ${of.toLocaleString()}건 기준${of < MIN_SAMPLE ? ' · 표본 적음' : ''}`;
const shortDate = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;

/** 관리자용 이용 통계 (이용자·재방문·기능·주제·만족도·시간대·알림) */
export const UsageStats: React.FC = () => {
  const isAdmin = useStore(isAdminStore);
  const [days, setDays] = useState(30);
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    setError(null);
    loadUsageStats(days)
      .then((next) => !cancelled && setStats(next))
      .catch((e) => {
        if (cancelled) return;
        console.warn('[supabase] 이용 통계 불러오기 실패:', e.message);
        setStats(null);
        setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, days]);

  if (!isAdmin) return <p className="dev__empty">이용 통계는 관리자만 볼 수 있어요.</p>;

  return (
    <>
      <div className="usage__periods" role="group" aria-label="통계 기간">
        {PERIODS.map((d) => (
          <button
            key={d}
            type="button"
            className={`dev__tab ${days === d ? 'dev__tab--active' : ''}`}
            aria-pressed={days === d}
            onClick={() => setDays(d)}
          >
            최근 {d}일
          </button>
        ))}
        {stats && <span className="dev__muted">{stats.from} ~ {stats.to} · 관리자 이용은 제외</span>}
      </div>

      {error && (
        <div className="dev__review" role="alert">
          <h4>통계를 불러오지 못했어요</h4>
          <p className="dev__muted">
            Supabase SQL Editor 에서 007_tarot_usage_stats.sql 을 실행했는지 확인해 주세요. ({error})
          </p>
        </div>
      )}
      {!error && !stats && <p className="dev__empty">불러오는 중...</p>}
      {stats && <Report stats={stats} />}
    </>
  );
};

const Report: React.FC<{ stats: Stats }> = ({ stats }) => {
  const { users, daily, revisit, categories, satisfaction: s, hours } = stats;
  const sum = (key: 'today' | 'ask') => daily.reduce((total, d) => total + d[key], 0);
  const reactions = s.up + s.down;
  const outcomes = s.hit + s.partial + s.miss;

  return (
    <>
      <div className="dev__tiles">
        <Tile
          label="이용자"
          value={`${(users.member + users.guest).toLocaleString()}명`}
          sub={`로그인 ${users.member.toLocaleString()} · 비로그인 ${users.guest.toLocaleString()}`}
        />
        <Tile label="다음 날 재방문" value={percent(revisit.nextDay)} sub={sample(revisit.nextDay.of, '방문')} />
        <Tile label="7일 안에 재방문" value={percent(revisit.week)} sub={sample(revisit.week.of, '방문')} />
        <Tile label="아침 알림 구독자" value={`${stats.pushSubscribers.toLocaleString()}명`} sub="현재 기준" />
      </div>

      <div className="dev__review">
        <h4>일별 이용자 수</h4>
        <Columns
          label="일별 이용자 수"
          series={[
            { name: '로그인', color: '#c04d82' },
            { name: '비로그인', color: '#2a78d6' },
          ]}
          points={daily.map((d) => ({ name: shortDate(d.date), values: [d.member, d.guest] }))}
          tickEvery={daily.length > 31 ? 14 : daily.length > 7 ? 5 : 1}
          unit="명"
        />
      </div>

      <div className="dev__review">
        <h4>기능별 이용 수</h4>
        <Bars rows={[{ name: '🎴 오늘의 타로', n: sum('today') }, { name: '💭 질문 타로', n: sum('ask') }]} />
      </div>

      <div className="dev__review">
        <h4>질문 주제</h4>
        {categories.length === 0 && <p className="dev__empty">데이터가 없습니다.</p>}
        <Bars
          rows={categories.map((c) => {
            const category = CATEGORY_BY_ID[c.id];
            const change = c.n - c.prev;
            return {
              name: category ? `${category.icon} ${category.name}` : c.id,
              n: c.n,
              note: change === 0 ? '변화 없음' : `${change > 0 ? '▲' : '▼'} ${Math.abs(change).toLocaleString()}`,
            };
          })}
        />
        {categories.length > 0 && <p className="dev__muted">▲▼ 는 바로 앞 {daily.length}일과 비교한 질문 수예요.</p>}
      </div>

      <div className="dev__review">
        <h4>질문 타로 만족도</h4>
        <div className="dev__tiles">
          <Tile
            label="👍 비율"
            value={percent({ n: s.up, of: reactions })}
            sub={reactions ? `👍 ${s.up} · 👎 ${s.down}${reactions < MIN_SAMPLE ? ' · 표본 적음' : ''}` : '아직 데이터 없음'}
          />
          <Tile
            label="적중률 (일부 맞음은 절반)"
            value={percent({ n: s.hit + s.partial / 2, of: outcomes })}
            sub={
              outcomes
                ? `맞음 ${s.hit} · 일부 ${s.partial} · 틀림 ${s.miss}${outcomes < MIN_SAMPLE ? ' · 표본 적음' : ''}`
                : '아직 데이터 없음'
            }
          />
          <Tile
            label="피드백 참여율"
            value={percent({ n: s.responded, of: s.answers })}
            sub={`답변 ${s.answers.toLocaleString()}건 중 ${s.responded.toLocaleString()}건`}
          />
        </div>
      </div>

      <div className="dev__review">
        <h4>시간대별 이용 수</h4>
        <Columns
          label="시간대별 이용 수"
          series={[{ name: '이용', color: '#c04d82' }]}
          points={hours.map((n, h) => ({ name: `${h}시`, values: [n] }))}
          tickEvery={3}
          unit="건"
        />
      </div>

      <p className="dev__muted">
        오늘의 타로는 하루 1회 제한을 적용한 날부터 모두 기록되고, 그 전은 히스토리에 저장한 것만 셉니다.
        비로그인 이용자는 브라우저 데이터를 지우면 새 사람으로 세어질 수 있어요. 재방문은 결과가 확정된 날만 계산합니다.
      </p>
    </>
  );
};

const Tile: React.FC<{ label: string; value: string; sub: string }> = ({ label, value, sub }) => (
  <div className="dev__tile">
    <span>{label}</span>
    <b>{value}</b>
    <small>{sub}</small>
  </div>
);

const Bars: React.FC<{ rows: { name: string; n: number; note?: string }[] }> = ({ rows }) => {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <>
      {rows.map((r) => (
        <div key={r.name} className="dev__bar usage__bar">
          <span>{r.name}</span>
          <div><i style={{ width: `${(r.n / max) * 100}%` }} /></div>
          <b>{r.n.toLocaleString()}</b>
          <small>{r.note}</small>
        </div>
      ))}
    </>
  );
};

/** 축의 최댓값: 데이터보다 크거나 같은 짝수 1·2·5 단위 수 (가운데 눈금도 정수가 되도록) */
const axisMax = (value: number) => {
  const target = Math.max(2, value);
  const unit = 10 ** Math.floor(Math.log10(target));
  return [1, 2, 4, 6, 8, 10].map((m) => m * unit).find((n) => n >= target && n % 2 === 0) as number;
};

interface ColumnsProps {
  label: string;
  series: { name: string; color: string }[];
  points: { name: string; values: number[] }[];
  /** 가로축 이름을 몇 칸마다 표시할지 */
  tickEvery: number;
  unit: string;
}

/** 세로 막대 그래프 (계열이 여러 개면 쌓음). 막대에 올리면 값이, 아래 '표로 보기'에는 전체 값이 나옴 */
const Columns: React.FC<ColumnsProps> = ({ label, series, points, tickEvery, unit }) => {
  const [active, setActive] = useState<number | null>(null);
  const total = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const max = axisMax(Math.max(...points.map((p) => total(p.values))));
  const point = active !== null ? points[active] : undefined;

  return (
    <div>
      {series.length > 1 && (
        <div className="usage__legend">
          {series.map((s) => (
            <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>
          ))}
        </div>
      )}
      <div className="usage__chart" aria-hidden="true">
        <div className="usage__axis">
          {[max, max / 2, 0].map((n) => <span key={n}>{n.toLocaleString()}</span>)}
        </div>
        <div className="usage__plot" onPointerLeave={() => setActive(null)}>
          {points.map((p, i) => (
            <div
              key={p.name}
              className={`usage__slot ${active === i ? 'usage__slot--active' : ''}`}
              onPointerEnter={() => setActive(i)}
            >
              <div className="usage__column">
                {p.values.map((v, k) =>
                  v > 0 ? (
                    <i key={series[k].name} style={{ height: `${(v / max) * 100}%`, background: series[k].color }} />
                  ) : null
                )}
              </div>
              {i % tickEvery === 0 && <span className="usage__tick">{p.name}</span>}
            </div>
          ))}
          {point && active !== null && (
            <div
              className="usage__tooltip"
              style={
                active < points.length / 2
                  ? { left: `${((active + 1) / points.length) * 100}%` }
                  : { right: `${(1 - active / points.length) * 100}%` }
              }
            >
              <b>{point.name}</b>
              {series.map((s, k) => (
                <span key={s.name}>
                  <i style={{ background: s.color }} />{s.name} {point.values[k].toLocaleString()}{unit}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
      <details className="usage__table">
        <summary>표로 보기</summary>
        <table className="dev__vtable" aria-label={label}>
          <thead>
            <tr><th>구분</th>{series.map((s) => <th key={s.name}>{s.name} ({unit})</th>)}</tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.name}><td>{p.name}</td>{p.values.map((v, k) => <td key={series[k].name}>{v.toLocaleString()}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
};
