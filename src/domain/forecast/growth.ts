// Game-level growth model. One product, not per campaign. The chain the planner
// reasons about, in plain terms:
//
//   spend ÷ CPI            → new installs / day
//   installs × retention   → how DAU accumulates and where it plateaus
//   DAU × (ad views × eCPM) → daily revenue
//   LTV vs CPI             → is a player worth more than they cost, and by when
//
// DAU dynamics use Little's Law: a population fed by a steady inflow settles at
// inflow × average residence time. Average residence time here is the area under
// the retention curve, so DAU grows until daily new users equal daily churn and
// plateaus at (installs/day × avg lifetime). That single identity is the whole
// "growth vs retention" story, made visible.
import type { Dataset } from '../seed/generator'

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)
const safe = (a: number, b: number) => (b > 0 ? a / b : 0)
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export interface GameInputs {
  dailySpend: number // paid UA $/day
  cpi: number // blended cost per install
  organicInstallsPerDay: number // non-paid installs/day
  d1: number // retention fractions
  d7: number
  d30: number
  adViewsPerDau: number // ad impressions per active user per day ("מס' צפיות")
  ecpm: number // $ per 1000 ad views
  iapArpdau: number // extra ARPDAU from IAP (0 for a pure-ads game)
  horizonDays: number
  startDau: number // current DAU the trajectory grows from
}

export interface GrowthResult {
  paidInstallsPerDay: number
  installsPerDay: number
  arpdau: number
  avgLifetimeDays: number // area under the retention curve (incl. install day)
  ltvPerInstall: number
  ltvCpiRatio: number // mature ROAS on paid installs (LTV ÷ CPI)
  d30RoasPerInstall: number
  unitPaybackDay: number | null // days for one install's cumulative revenue to cover its CPI
  steadyStateDau: number
  dauAtHorizon: number
  dailyRevenueAtHorizon: number
  dailySpend: number
  growingAtHorizon: boolean // still climbing toward the plateau?
  retention: number[] // ret(age) 0..cap
  trajectory: { date: string; dau: number; revenue: number; spend: number; cumNet: number }[]
  totalInstalls: number
  totalSpend: number
  totalRevenue: number
  totalNet: number
}

const RET_CAP = 180

// Retention curve fitted through the D1/D7/D30 anchors as a power law
// ret(age)=A·age^b, forced to 1 at install and kept monotonic. Two+ anchors fit
// the slope; otherwise a gentle default decay is used.
export function retentionArray(d1: number, d7: number, d30: number, cap = RET_CAP): number[] {
  const pts: [number, number][] = ([[1, d1], [7, d7], [30, d30]] as [number, number][])
    .filter(([, y]) => y > 0 && y < 1)
  let b = -0.5
  let lnA = Math.log(clamp(d1 || 0.15, 0.005, 0.95))
  if (pts.length >= 2) {
    const xs = pts.map(([a]) => Math.log(a))
    const ys = pts.map(([, y]) => Math.log(y))
    const n = pts.length
    const sx = sum(xs), sy = sum(ys)
    const sxx = sum(xs.map((x) => x * x))
    const sxy = sum(xs.map((x, i) => x * ys[i]))
    const denom = n * sxx - sx * sx
    b = clamp(denom !== 0 ? (n * sxy - sx * sy) / denom : -0.5, -2.5, -0.03)
    lnA = (sy - b * sx) / n
  }
  const arr: number[] = [1]
  for (let a = 1; a <= cap; a++) {
    const v = clamp(Math.exp(lnA + b * Math.log(a)), 0, 1)
    arr[a] = Math.min(v, arr[a - 1])
  }
  return arr
}

export function simulateGrowth(inp: GameInputs): GrowthResult {
  const H = Math.max(1, Math.round(inp.horizonDays))
  const ret = retentionArray(inp.d1, inp.d7, inp.d30)
  const L = sum(ret) // avg lifetime in active-days (includes install day)
  const paid = safe(inp.dailySpend, inp.cpi)
  const I = paid + Math.max(0, inp.organicInstallsPerDay)
  const arpdau = Math.max(0, inp.adViewsPerDau * inp.ecpm) / 1000 + Math.max(0, inp.iapArpdau)

  // DAU trajectory (Little's Law recurrence): each day add I, lose DAU/L to churn.
  const dau: number[] = [Math.max(0, inp.startDau)]
  for (let t = 1; t <= H; t++) {
    const next = dau[t - 1] + I - dau[t - 1] / L
    dau[t] = Math.max(0, next)
  }
  const steadyStateDau = I * L
  const dauAtHorizon = dau[H]
  const dailyRevenueAtHorizon = dauAtHorizon * arpdau

  // Unit economics
  const ltvPerInstall = arpdau * L
  const ltvCpiRatio = safe(ltvPerInstall, inp.cpi)
  const d30Cum = arpdau * sum(ret.slice(0, 31))
  const d30RoasPerInstall = safe(d30Cum, inp.cpi)
  let unitPaybackDay: number | null = null
  let cum = 0
  for (let age = 0; age <= RET_CAP; age++) {
    cum += ret[age] * arpdau
    if (cum >= inp.cpi && inp.cpi > 0) { unitPaybackDay = age; break }
  }

  // Trajectory series (sampled) + running P&L
  const trajectory: GrowthResult['trajectory'] = []
  let cumNet = 0
  let totalRevenue = 0
  const stride = Math.max(1, Math.round(H / 90))
  for (let t = 0; t <= H; t++) {
    const revenue = dau[t] * arpdau
    totalRevenue += revenue
    cumNet += revenue - inp.dailySpend
    if (t % stride === 0 || t === H) {
      trajectory.push({ date: `D${t}`, dau: Math.round(dau[t]), revenue, spend: inp.dailySpend, cumNet })
    }
  }

  const growingAtHorizon = dauAtHorizon < steadyStateDau * 0.97
  const totalSpend = inp.dailySpend * H

  return {
    paidInstallsPerDay: paid,
    installsPerDay: I,
    arpdau,
    avgLifetimeDays: L,
    ltvPerInstall,
    ltvCpiRatio,
    d30RoasPerInstall,
    unitPaybackDay,
    steadyStateDau,
    dauAtHorizon,
    dailyRevenueAtHorizon,
    dailySpend: inp.dailySpend,
    growingAtHorizon,
    retention: ret,
    trajectory,
    totalInstalls: I * H,
    totalSpend,
    totalRevenue,
    totalNet: totalRevenue - totalSpend,
  }
}

// Seed the model from the game's own recent live facts, so it opens grounded and
// the user edits from reality rather than a blank slate.
export function deriveGameDefaults(ds: Dataset): GameInputs {
  const pd = [...(ds.product_daily ?? [])].sort((a, b) => (a.date < b.date ? 1 : -1))
  const recentDates = pd.slice(0, 7)
  const avg = (f: (r: typeof pd[number]) => number) =>
    recentDates.length ? sum(recentDates.map(f)) / recentDates.length : 0

  const startDau = pd[0]?.dau ?? 0
  const avgDau = avg((r) => r.dau) || startDau
  const avgNewUsers = avg((r) => r.new_users)
  const avgImpr = avg((r) => r.ad_impressions)

  // Spend & paid installs from the last 7 days that have spend
  const spendByDate = new Map<string, number>()
  for (const s of ds.spend) spendByDate.set(s.date, (spendByDate.get(s.date) ?? 0) + s.spend)
  const spendDates = [...spendByDate.keys()].sort().slice(-7)
  const dailySpend = spendDates.length ? sum(spendDates.map((d) => spendByDate.get(d) ?? 0)) / spendDates.length : 0

  const cohortByDate = new Map<string, number>()
  for (const c of ds.cohorts) cohortByDate.set(c.cohort_date, (cohortByDate.get(c.cohort_date) ?? 0) + c.installs)
  const cohDates = [...cohortByDate.keys()].sort().slice(-7)
  const paidInstalls = cohDates.length ? sum(cohDates.map((d) => cohortByDate.get(d) ?? 0)) / cohDates.length : 0
  const cpi = paidInstalls > 0 ? dailySpend / paidInstalls : 0.3
  const organic = Math.max(0, avgNewUsers - paidInstalls)

  // Retention from the (freshly rebuilt) cohort retention triangle
  const retAgg = new Map<number, { inst: number; ret: number }>()
  for (const r of ds.cohort_retention ?? []) {
    const e = retAgg.get(r.age) ?? { inst: 0, ret: 0 }
    e.inst += r.installs
    e.ret += r.retained
    retAgg.set(r.age, e)
  }
  const retAt = (age: number): number => {
    const e = retAgg.get(age)
    return e && e.inst > 0 ? e.ret / e.inst : 0
  }
  const maxAge = Math.max(0, ...[...retAgg.keys()])
  // Fit through whatever mature ages exist, then read D1/D7/D30 off the fit so
  // sparse young data still yields sensible anchors.
  const observed: [number, number][] = []
  for (let a = 1; a <= maxAge; a++) {
    const v = retAt(a)
    if (v > 0) observed.push([a, v])
  }
  let d1 = retAt(1) || 0.2
  let d7 = retAt(7)
  let d30 = retAt(30)
  if ((!d7 || !d30) && observed.length >= 2) {
    const xs = observed.map(([a]) => Math.log(a))
    const ys = observed.map(([, y]) => Math.log(y))
    const n = observed.length, sx = sum(xs), sy = sum(ys)
    const sxx = sum(xs.map((x) => x * x)), sxy = sum(xs.map((x, i) => x * ys[i]))
    const denom = n * sxx - sx * sx
    const b = clamp(denom !== 0 ? (n * sxy - sx * sy) / denom : -0.6, -2.5, -0.05)
    const lnA = (sy - b * sx) / n
    const fit = (age: number) => clamp(Math.exp(lnA + b * Math.log(age)), 0, 1)
    if (!d1) d1 = fit(1)
    if (!d7) d7 = fit(7)
    if (!d30) d30 = fit(30)
  }
  d1 = clamp(d1 || 0.2, 0.01, 0.95)
  d7 = clamp(d7 || d1 * 0.4, 0.005, d1)
  d30 = clamp(d30 || d7 * 0.5, 0.002, d7)

  // Monetization: ad views per DAU and eCPM from impressions vs ad revenue
  const adViewsPerDau = avgDau > 0 ? avgImpr / avgDau : 0
  const revByDate = new Map<string, number>()
  for (const r of ds.revenue_daily ?? []) revByDate.set(r.date, (revByDate.get(r.date) ?? 0) + r.revenue_usd)
  const revDates = [...revByDate.keys()].sort().slice(-7)
  const avgRev = revDates.length ? sum(revDates.map((d) => revByDate.get(d) ?? 0)) / revDates.length : 0
  const ecpm = avgImpr > 0 ? (avgRev / avgImpr) * 1000 : 0

  return {
    dailySpend: round2(dailySpend),
    cpi: round2(cpi || 0.3),
    organicInstallsPerDay: Math.round(organic),
    d1, d7, d30,
    adViewsPerDau: round2(adViewsPerDau || 0),
    ecpm: round2(ecpm || 0),
    iapArpdau: 0,
    horizonDays: 90,
    startDau: Math.round(startDau),
  }
}

const round2 = (v: number) => Math.round(v * 100) / 100
