// Product analytics: in-game behavior from Aego events — DAU composition,
// engagement intensity, and the level-progression funnel with difficulty
// diagnostics. Live-source only; simulation mode shows an honest empty state.
import { clsx } from 'clsx'
import { Gamepad2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { AreaTrend, BarsChart, TrendChart } from '@/components/charts'
import { Card, EmptyState, HelpTip, SectionTitle, Select } from '@/components/ui'
import { fmtNum, fmtPct, isoDaysAgo } from '@/lib/format'
import { useApp } from '@/state/store'

type Window = '7' | '14' | '30'

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)
const safe = (a: number, b: number) => (b > 0 ? a / b : 0)

export function ProductAnalytics() {
  const app = useApp()
  const ds = app.dataset!
  const [windowDays, setWindowDays] = useState<Window>('14')

  const daily = useMemo(() =>
    (ds.product_daily ?? [])
      .filter((r) => r.date >= isoDaysAgo(Number(windowDays)))
      .sort((a, b) => a.date.localeCompare(b.date)),
    [ds, windowDays])
  const funnel = ds.level_funnel ?? []

  if (daily.length === 0) {
    return (
      <div className="animate-fade-in">
        <Header windowDays={windowDays} setWindowDays={setWindowDays} />
        <Card className="mt-4">
          <EmptyState
            icon={<Gamepad2 size={22} />}
            title="Product analytics needs the live source"
            message="DAU, sessions and the level funnel come from Aego game events — not available in simulation mode. Connect the live workspace to see them."
          />
        </Card>
      </div>
    )
  }

  // KPI row (latest full day = yesterday; today is partial)
  const lastFull = daily.filter((r) => r.date < isoDaysAgo(0)).slice(-1)[0] ?? daily[daily.length - 1]
  const win = {
    dau: sum(daily.map((r) => r.dau)) / daily.length,
    newShare: safe(sum(daily.map((r) => r.new_users)), sum(daily.map((r) => r.dau))),
    sessionsPerDau: safe(sum(daily.map((r) => r.sessions)), sum(daily.map((r) => r.dau))),
    levelsPerDau: safe(sum(daily.map((r) => r.level_completes)), sum(daily.map((r) => r.dau))),
    adsPerDau: safe(sum(daily.map((r) => r.ad_impressions)), sum(daily.map((r) => r.dau))),
    completionRate: safe(sum(daily.map((r) => r.level_completes)), sum(daily.map((r) => r.level_starts))),
  }

  const dauTrend = daily.map((r) => ({
    date: r.date,
    new: r.new_users,
    returning: Math.max(0, r.dau - r.new_users),
  }))
  const engagementTrend = daily.map((r) => ({
    date: r.date,
    sessions: Number(safe(r.sessions, r.dau).toFixed(2)),
    levels: Number(safe(r.level_completes, r.dau).toFixed(1)),
    ads: Number(safe(r.ad_impressions, r.dau).toFixed(1)),
  }))

  // Level funnel: reach (users_started) with drop + difficulty markers
  const funnelBars = funnel.filter((f) => f.level <= 40).map((f, i, arr) => {
    const prev = i > 0 ? arr[i - 1].users_started : f.users_started
    const drop = prev > 0 ? 1 - f.users_started / prev : 0
    return {
      date: `L${f.level}`,
      users: f.users_started,
      drop,
      completion: safe(f.users_completed, f.users_started),
      duration: f.avg_duration_s,
    }
  })

  // Difficulty diagnostics: worst drop-offs and slowest levels
  const medianDuration = [...funnel.map((f) => f.avg_duration_s)].sort((a, b) => a - b)[Math.floor(funnel.length / 2)] ?? 0
  const problems = funnel
    .map((f, i, arr) => {
      const prev = i > 0 ? arr[i - 1].users_started : f.users_started
      return {
        level: f.level,
        reach: f.users_started,
        dropFromPrev: prev > 0 ? 1 - f.users_started / prev : 0,
        completion: safe(f.users_completed, f.users_started),
        duration: f.avg_duration_s,
        attemptsPerUser: safe(f.attempts, f.users_started),
      }
    })
    .filter((p) => p.reach >= 50)
    .map((p) => ({
      ...p,
      // Drop-off dominates; failure adds; slow solves contribute but are capped
      // so late "long but fair" levels don't drown out early churn walls.
      score: p.dropFromPrev * 3 + (1 - p.completion) +
        Math.min(0.4, Math.max(0, p.duration / Math.max(medianDuration, 1) - 1) * 0.15),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .sort((a, b) => a.level - b.level)

  return (
    <div className="animate-fade-in">
      <Header windowDays={windowDays} setWindowDays={setWindowDays} />

      {/* KPI strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mt-4 mb-4">
        <Kpi label="DAU (yesterday)" value={fmtNum(lastFull.dau)} hint={`Distinct active users on ${lastFull.date}. Window average: ${fmtNum(win.dau)}.`} />
        <Kpi label="New-user share" value={fmtPct(win.newShare, 0)} hint="New users ÷ DAU across the window — how UA-driven the audience currently is." />
        <Kpi label="Sessions / DAU" value={win.sessionsPerDau.toFixed(1)} hint="session_start events per active user per day." />
        <Kpi label="Levels / DAU" value={win.levelsPerDau.toFixed(1)} hint="Level completes per active user per day — core-loop intensity." />
        <Kpi label="Level completion" value={fmtPct(win.completionRate, 0)} hint="level_complete ÷ level_start across the window." />
        <Kpi label="Ads / DAU" value={win.adsPerDau.toFixed(1)} hint="Ad impressions per active user per day — the monetization engine." />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
        <Card className="p-4">
          <SectionTitle title="DAU — new vs returning" hint="Stacked daily actives split by first-seen date. A returning base growing under the new-user layer = retention compounding." />
          <AreaTrend
            data={dauTrend}
            series={[
              { key: 'returning', name: 'Returning', color: '#34d399' },
              { key: 'new', name: 'New', color: '#5e8dff' },
            ]}
            stacked
            height={220}
            fmt={(v) => fmtNum(v)}
            yFmt={(v) => fmtNum(v)}
          />
        </Card>
        <Card className="p-4">
          <SectionTitle title="Engagement intensity per DAU" hint="Sessions, level completes and ad impressions normalized per active user — trends here move revenue before revenue moves." />
          <TrendChart
            data={engagementTrend}
            series={[
              { key: 'levels', name: 'Levels / DAU', color: '#c084fc' },
              { key: 'ads', name: 'Ads / DAU', color: '#fbbf24' },
              { key: 'sessions', name: 'Sessions / DAU', color: '#5e8dff', dashed: true },
            ]}
            height={220}
            fmt={(v) => String(v)}
            yFmt={(v) => String(v)}
          />
        </Card>
      </div>

      <Card className="p-4 mb-4">
        <SectionTitle
          title="Level progression funnel"
          hint="Unique users who STARTED each level (all-time). Red bars mark a ≥12% drop from the previous level — content walls and churn points."
        />
        <BarsChart
          data={funnelBars}
          xKey="date"
          bars={[{ key: 'users', name: 'Users reached', color: '#5e8dff' }]}
          height={240}
          fmt={(v) => fmtNum(v)}
          yFmt={(v) => fmtNum(v)}
          colorBy={(row) => (Number(row.drop) >= 0.12 ? '#f87171' : '#5e8dff')}
        />
      </Card>

      <Card className="p-4">
        <SectionTitle
          title="Difficulty hotspots"
          hint="Levels scored by drop-off from the previous level, failure rate, and solve time vs the median — the top candidates for tuning."
        />
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line">
                {['Level', 'Users reached', 'Drop from prev.', 'Completion', 'Avg solve time', 'Attempts / user'].map((h, i) => (
                  <th key={h} className={clsx('label-2xs py-2.5 px-3 whitespace-nowrap', i === 0 ? 'text-left' : 'text-right')}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {problems.map((p) => (
                <tr key={p.level} className="border-b border-line/60 last:border-0">
                  <td className="py-2 px-3 font-bold">Level {p.level}</td>
                  <td className="py-2 px-3 text-right num">{fmtNum(p.reach)}</td>
                  <td className={clsx('py-2 px-3 text-right num font-semibold', p.dropFromPrev >= 0.12 ? 'text-bad-400' : p.dropFromPrev >= 0.06 ? 'text-warn-400' : 'text-ink-hi')}>
                    −{fmtPct(p.dropFromPrev, 1)}
                  </td>
                  <td className={clsx('py-2 px-3 text-right num', p.completion < 0.85 ? 'text-warn-400' : 'text-ink-hi')}>{fmtPct(p.completion, 0)}</td>
                  <td className={clsx('py-2 px-3 text-right num', p.duration > medianDuration * 2 ? 'text-bad-400 font-semibold' : 'text-ink-hi')}>
                    {p.duration.toFixed(0)}s
                  </td>
                  <td className="py-2 px-3 text-right num">{p.attemptsPerUser.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-2xs text-ink-low mt-3 leading-relaxed">
          Median solve time across levels: {medianDuration.toFixed(0)}s. Levels with big drops AND long solve times are difficulty walls;
          big drops with normal solve times usually mean session-end points — tune the first, place rewards at the second.
        </p>
      </Card>
    </div>
  )
}

function Header({ windowDays, setWindowDays }: { windowDays: Window; setWindowDays: (w: Window) => void }) {
  return (
    <div className="flex items-start justify-between gap-3 flex-wrap">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight flex items-center gap-2">
          <Gamepad2 size={20} className="text-brand-300" /> Product Analytics
        </h1>
        <p className="text-[13px] text-ink-mid">In-game behavior from Aego events — DAU composition, engagement intensity, and the level funnel.</p>
      </div>
      <Select
        value={windowDays}
        onChange={setWindowDays}
        options={[
          { value: '7', label: 'Last 7 days' },
          { value: '14', label: 'Last 14 days' },
          { value: '30', label: 'Last 30 days' },
        ]}
      />
    </div>
  )
}

function Kpi({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Card className="p-3.5">
      <div className="flex items-center gap-1.5 mb-1">
        <span className="label-2xs">{label}</span>
        <HelpTip text={hint} />
      </div>
      <div className="text-xl font-extrabold num tracking-tight">{value}</div>
    </Card>
  )
}
