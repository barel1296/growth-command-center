// PREDICTION — a game-level growth model. Not campaigns: the whole product.
// Set how much you spend, what an install costs, how well players stick, and how
// much a session is worth — and watch DAU, revenue and payback move together.
// The core identity on show: DAU plateaus at installs/day × average lifetime, so
// growth is a tug-of-war between how fast you buy and how well you retain.
import { Compass, RotateCcw, Sparkles, TrendingDown, TrendingUp } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { AreaTrend, TrendChart } from '@/components/charts'
import { Card, HelpTip, SectionTitle } from '@/components/ui'
import { fmtMoney, fmtNum, fmtPct, fmtX } from '@/lib/format'
import { useApp } from '@/state/store'
import { GameInputs, deriveGameDefaults, simulateGrowth } from '@/domain/forecast/growth'

const LS_KEY = 'gcc.v4.growth'

function loadOverrides(): Partial<GameInputs> {
  try {
    const raw = localStorage.getItem(LS_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

export function Prediction() {
  const app = useApp()
  const ds = app.dataset!

  const defaults = useMemo(() => deriveGameDefaults(ds), [ds])
  const [overrides, setOverrides] = useState<Partial<GameInputs>>(() => loadOverrides())

  const inputs: GameInputs = useMemo(() => ({ ...defaults, ...overrides }), [defaults, overrides])
  const r = useMemo(() => simulateGrowth(inputs), [inputs])
  const now = useMemo(() => simulateGrowth(defaults), [defaults]) // "as-is" baseline

  useEffect(() => {
    try { localStorage.setItem(LS_KEY, JSON.stringify(overrides)) } catch { /* ignore */ }
  }, [overrides])

  const set = (k: keyof GameInputs, v: number) => setOverrides((o) => ({ ...o, [k]: v }))
  const reset = () => setOverrides({})
  const dirty = Object.keys(overrides).length > 0

  const money = (v: number) => fmtMoney(v, v !== 0 && Math.abs(v) < 100 ? 2 : 0)
  const dauDelta = now.dauAtHorizon > 0 ? r.dauAtHorizon / now.dauAtHorizon - 1 : 0
  const dailyPL = r.dailyRevenueAtHorizon - r.dailySpend

  return (
    <div className="animate-fade-in">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h1 className="text-lg font-extrabold tracking-tight flex items-center gap-2">
            <Compass size={18} className="text-brand-300" /> Prediction
          </h1>
          <p className="text-[13px] text-ink-mid mt-0.5 max-w-2xl">
            A growth model for the whole game. Change what you spend, how players retain, and how
            a session monetizes — and see where DAU, revenue and payback land.
          </p>
        </div>
        <button
          onClick={reset} disabled={!dirty}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-mid hover:text-ink-hi disabled:opacity-40 disabled:cursor-not-allowed px-2.5 py-1.5 rounded-lg hover:bg-surface-3 transition-colors"
          title="Reset every lever to the game's current live numbers"
        >
          <RotateCcw size={13} /> Reset to live
        </button>
      </div>

      {/* ── Levers, grouped by the three growth forces ─────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mb-4">
        <LeverGroup title="Acquisition" accent="#5e8dff" hint="How fast you pour new users in. Installs per day = spend ÷ CPI, plus organic.">
          <Lever label="Daily UA spend" prefix="$" value={inputs.dailySpend} now={defaults.dailySpend} step={50} onChange={(v) => set('dailySpend', v)} />
          <Lever label="Blended CPI" prefix="$" value={inputs.cpi} now={defaults.cpi} step={0.05} onChange={(v) => set('cpi', v)} />
          <Lever label="Organic installs / day" value={inputs.organicInstallsPerDay} now={defaults.organicInstallsPerDay} step={5} onChange={(v) => set('organicInstallsPerDay', v)} />
          <Readout label="→ New installs / day" value={fmtNum(Math.round(r.installsPerDay))} strong />
        </LeverGroup>

        <LeverGroup title="Retention" accent="#34d399" hint="How well players stick. The area under this curve is the average lifetime — the multiplier that turns installs/day into a DAU ceiling.">
          <Lever label="D1 retention" suffix="%" value={inputs.d1 * 100} now={defaults.d1 * 100} step={1} onChange={(v) => set('d1', clampPct(v))} />
          <Lever label="D7 retention" suffix="%" value={inputs.d7 * 100} now={defaults.d7 * 100} step={0.5} onChange={(v) => set('d7', clampPct(v))} />
          <Lever label="D30 retention" suffix="%" value={inputs.d30 * 100} now={defaults.d30 * 100} step={0.5} onChange={(v) => set('d30', clampPct(v))} />
          <Readout label="→ Avg lifetime" value={`${r.avgLifetimeDays.toFixed(1)} days`} strong />
        </LeverGroup>

        <LeverGroup title="Monetization" accent="#f4a742" hint="What an active day is worth. ARPDAU = ad views per DAU × eCPM ÷ 1000, plus any IAP.">
          <Lever label="Ad views / DAU" value={inputs.adViewsPerDau} now={defaults.adViewsPerDau} step={0.5} onChange={(v) => set('adViewsPerDau', v)} />
          <Lever label="eCPM" prefix="$" value={inputs.ecpm} now={defaults.ecpm} step={0.5} onChange={(v) => set('ecpm', v)} />
          <Lever label="IAP ARPDAU" prefix="$" value={inputs.iapArpdau} now={defaults.iapArpdau} step={0.01} onChange={(v) => set('iapArpdau', v)} />
          <Readout label="→ ARPDAU" value={money(r.arpdau)} strong />
        </LeverGroup>
      </div>

      {/* ── Unit economics headline ────────────────────────────────────────── */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
        <Kpi label="LTV / install" value={money(r.ltvPerInstall)} sub={`${r.avgLifetimeDays.toFixed(1)}d × ARPDAU`} />
        <Kpi label="CPI" value={money(inputs.cpi)} sub="cost to acquire" />
        <Kpi
          label="LTV : CPI"
          value={`${r.ltvCpiRatio.toFixed(2)}×`}
          sub="mature return"
          tone={r.ltvCpiRatio >= 1.3 ? 'good' : r.ltvCpiRatio >= 1 ? 'warn' : 'bad'}
        />
        <Kpi
          label="D30 ROAS"
          value={fmtX(r.d30RoasPerInstall)}
          sub="per install"
          tone={r.d30RoasPerInstall >= 1 ? 'good' : r.d30RoasPerInstall >= 0.6 ? 'warn' : 'bad'}
        />
        <Kpi
          label="Payback"
          value={r.unitPaybackDay != null ? `Day ${r.unitPaybackDay}` : '> 180d'}
          sub={r.unitPaybackDay != null ? 'install pays for itself' : 'never, at this ARPDAU'}
          tone={r.unitPaybackDay != null && r.unitPaybackDay <= 30 ? 'good' : r.unitPaybackDay != null ? 'warn' : 'bad'}
        />
        <Kpi
          label="Daily P&L @ plateau"
          value={`${dailyPL >= 0 ? '+' : '−'}${money(Math.abs(dailyPL))}`}
          sub="revenue − UA spend"
          tone={dailyPL >= 0 ? 'good' : 'bad'}
        />
      </div>

      {/* ── DAU trajectory (the hero) ──────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4">
        <Card className="p-4 lg:col-span-2">
          <SectionTitle
            title="DAU trajectory"
            hint="Little's Law: a steady inflow of installs settles at inflow × average lifetime. DAU climbs until daily new users equal daily churn, then plateaus."
            right={
              <span className={`text-2xs font-bold inline-flex items-center gap-1 ${r.growingAtHorizon ? 'text-ok-400' : 'text-ink-mid'}`}>
                {r.growingAtHorizon ? <><TrendingUp size={12} /> still climbing</> : <><TrendingDown size={12} /> at plateau</>}
              </span>
            }
          />
          <div className="mt-2">
            <TrendChart
              height={230}
              data={r.trajectory.map((p) => ({ date: p.date, dau: p.dau, ceiling: Math.round(r.steadyStateDau) }))}
              series={[
                { key: 'dau', name: 'DAU', color: '#5e8dff' },
                { key: 'ceiling', name: 'Steady-state ceiling', color: '#8aa0c6', dashed: true },
              ]}
              yFmt={(v) => fmtNum(v)}
              fmt={(v) => fmtNum(v)}
            />
          </div>
          <div className="mt-2 grid grid-cols-3 gap-3 text-center">
            <MiniKpi label="DAU now" value={fmtNum(Math.round(inputs.startDau))} />
            <MiniKpi label={`DAU @ D${inputs.horizonDays}`} value={fmtNum(Math.round(r.dauAtHorizon))} delta={dauDelta} />
            <MiniKpi label="Plateau (ceiling)" value={fmtNum(Math.round(r.steadyStateDau))} />
          </div>
        </Card>

        {/* Revenue vs spend */}
        <Card className="p-4">
          <SectionTitle title="Revenue vs. UA spend" hint="Daily game revenue (DAU × ARPDAU) against daily UA spend. Where revenue overtakes spend, the game funds its own growth." />
          <div className="mt-2">
            <AreaTrend
              height={196}
              data={r.trajectory.map((p) => ({ date: p.date, revenue: Math.round(p.revenue), spend: Math.round(p.spend) }))}
              series={[
                { key: 'revenue', name: 'Daily revenue', color: '#34d399' },
                { key: 'spend', name: 'Daily UA spend', color: '#f4a742' },
              ]}
              yFmt={(v) => fmtMoney(v, 0)}
              fmt={(v) => fmtMoney(v, 0)}
            />
          </div>
          <div className="mt-2 space-y-1.5">
            <Readout label={`Revenue / ${inputs.horizonDays}d`} value={money(r.totalRevenue)} />
            <Readout label={`UA spend / ${inputs.horizonDays}d`} value={money(r.totalSpend)} />
            <Readout label={`Net / ${inputs.horizonDays}d`} value={`${r.totalNet >= 0 ? '+' : '−'}${money(Math.abs(r.totalNet))}`} tone={r.totalNet >= 0 ? 'good' : 'bad'} strong />
          </div>
        </Card>
      </div>

      {/* ── Plain-language readout ─────────────────────────────────────────── */}
      <Card className="p-4">
        <div className="flex items-start gap-3">
          <div className="w-8 h-8 rounded-lg bg-brand-500/15 flex items-center justify-center shrink-0">
            <Sparkles size={16} className="text-brand-300" />
          </div>
          <div className="text-[13px] text-ink-mid leading-relaxed space-y-2">
            <p>
              At <b className="text-ink-hi">{money(inputs.dailySpend)}/day</b> and a{' '}
              <b className="text-ink-hi">{money(inputs.cpi)}</b> CPI you buy{' '}
              <b className="text-ink-hi">{fmtNum(Math.round(r.paidInstallsPerDay))}</b> installs/day
              {inputs.organicInstallsPerDay > 0 && <> (+{fmtNum(inputs.organicInstallsPerDay)} organic)</>}.
              With D1 {fmtPct(inputs.d1)} → D30 {fmtPct(inputs.d30)}, the average player stays{' '}
              <b className="text-ink-hi">{r.avgLifetimeDays.toFixed(1)} days</b>, so DAU settles around{' '}
              <b className="text-ink-hi">{fmtNum(Math.round(r.steadyStateDau))}</b>{' '}
              {r.steadyStateDau >= inputs.startDau
                ? <>— up from {fmtNum(Math.round(inputs.startDau))} today.</>
                : <>— down from {fmtNum(Math.round(inputs.startDau))} today.</>}
            </p>
            <p>
              Each player is worth <b className="text-ink-hi">{money(r.ltvPerInstall)}</b> over their life vs{' '}
              <b className="text-ink-hi">{money(inputs.cpi)}</b> to acquire — a{' '}
              <b className={r.ltvCpiRatio >= 1 ? 'text-ok-400' : 'text-bad-400'}>{r.ltvCpiRatio.toFixed(2)}× </b>
              lifetime return, but only <b className={r.d30RoasPerInstall >= 1 ? 'text-ok-400' : 'text-warn-400'}>{fmtX(r.d30RoasPerInstall)}</b> by D30, so cash comes back{' '}
              {r.unitPaybackDay != null ? <>on <b className="text-ink-hi">day {r.unitPaybackDay}</b>.</> : <>only beyond 180 days at this ARPDAU.</>}{' '}
              {r.ltvCpiRatio < 1
                ? 'Below 1×, scaling spend loses money on every install — fix retention or monetization first.'
                : r.growingAtHorizon
                  ? 'The game is profitable per install and DAU is still climbing toward its ceiling.'
                  : 'DAU has reached its ceiling — to grow further, raise spend, CPI efficiency, or retention.'}
            </p>
          </div>
        </div>
      </Card>

      <p className="mt-3 text-2xs text-ink-low flex items-start gap-1.5">
        <Sparkles size={11} className="text-brand-300 mt-0.5 shrink-0" />
        Seeded from the game's last 7 days of live data (spend, CPI, retention triangle, ad views, eCPM). A planning
        surface — nothing here changes spend in Meta or writes to the workspace.
      </p>
    </div>
  )
}

// ── Building blocks ──────────────────────────────────────────────────────────

const clampPct = (v: number) => Math.min(0.98, Math.max(0, v / 100))

function LeverGroup({ title, accent, hint, children }: { title: string; accent: string; hint: string; children: React.ReactNode }) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-1.5 mb-3">
        <span className="w-2 h-2 rounded-full" style={{ background: accent }} />
        <span className="text-[13px] font-bold text-ink-hi">{title}</span>
        <HelpTip text={hint} />
      </div>
      <div className="space-y-2.5">{children}</div>
    </Card>
  )
}

function Lever({ label, value, now, onChange, prefix, suffix, step = 1 }: {
  label: string; value: number; now: number; onChange: (v: number) => void
  prefix?: string; suffix?: string; step?: number
}) {
  const [text, setText] = useState(fmtField(value))
  const [focused, setFocused] = useState(false)
  useEffect(() => { if (!focused) setText(fmtField(value)) }, [value, focused])
  const changed = Math.abs(value - now) > 1e-6
  const commit = () => {
    const v = parseFloat(text)
    onChange(isFinite(v) ? v : 0)
  }
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <div className="text-xs font-medium text-ink-mid truncate">{label}</div>
        <div className="text-2xs text-ink-low">now: {prefix}{fmtField(now)}{suffix}</div>
      </div>
      <div className={`inline-flex items-center gap-0.5 bg-surface-2 border rounded-lg px-2 py-1 w-[104px] shrink-0 focus-within:border-brand-400 ${changed ? 'border-brand-500/60' : 'border-line'}`}>
        {prefix && <span className="text-2xs text-ink-low">{prefix}</span>}
        <input
          inputMode="decimal" step={step} value={text}
          onChange={(e) => setText(e.target.value.replace(/[^0-9.]/g, ''))}
          onFocus={() => setFocused(true)}
          onBlur={() => { setFocused(false); commit() }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
          className="w-full bg-transparent outline-none text-right num text-[13px] font-semibold text-ink-hi"
          aria-label={label}
        />
        {suffix && <span className="text-2xs text-ink-low">{suffix}</span>}
      </div>
    </div>
  )
}

function Readout({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: 'good' | 'bad' }) {
  const c = tone === 'good' ? 'text-ok-400' : tone === 'bad' ? 'text-bad-400' : strong ? 'text-brand-300' : 'text-ink-mid'
  return (
    <div className="flex items-center justify-between gap-2 pt-1 border-t border-line/60 first:border-0">
      <span className="text-xs text-ink-low">{label}</span>
      <span className={`num font-bold text-[13px] ${c}`}>{value}</span>
    </div>
  )
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'good' | 'warn' | 'bad' }) {
  const c = tone === 'good' ? 'text-ok-400' : tone === 'warn' ? 'text-warn-400' : tone === 'bad' ? 'text-bad-400' : 'text-ink-hi'
  return (
    <Card className="p-3.5">
      <div className="label-2xs mb-1">{label}</div>
      <div className={`text-xl font-extrabold num tracking-tight ${c}`}>{value}</div>
      {sub && <div className="text-2xs text-ink-low mt-0.5 truncate">{sub}</div>}
    </Card>
  )
}

function MiniKpi({ label, value, delta }: { label: string; value: string; delta?: number }) {
  return (
    <div className="bg-surface-1/60 rounded-lg py-2">
      <div className="label-2xs">{label}</div>
      <div className="text-base font-extrabold num tracking-tight">{value}</div>
      {delta !== undefined && Math.abs(delta) > 0.005 && (
        <div className={`text-2xs font-semibold num ${delta > 0 ? 'text-ok-400' : 'text-bad-400'}`}>
          {delta > 0 ? '▲' : '▼'} {Math.abs(delta * 100).toFixed(0)}%
        </div>
      )}
    </div>
  )
}

function fmtField(v: number): string {
  if (!isFinite(v)) return '0'
  const r = Math.round(v * 100) / 100
  return String(r)
}
