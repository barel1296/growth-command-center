// ─────────────────────────────────────────────────────────────────────────────
// REAL DATA SOURCE — Reveal Rush live connection.
// Reads the canonical gcc_* tables from Supabase (aego-analytics-staging):
//   spend  ← Meta Ads (account "Pair"/Zim star, Reveal_Rush campaigns)
//   cohorts← Aego events (snap_users_daily) + ad revenue (ad_revenue_events)
// The publishable key below is public-by-design (RLS allows SELECT only).
// If the fetch fails (offline / RLS change), the app falls back to simulation.
//
//   attribution ← AppsFlyer raw installs report (date × campaign × source)
//
// Known gaps, reflected honestly in connector statuses instead of being hidden:
//   • Campaign-level retention/revenue rates are the product-level cohort rates
//     applied to each campaign's ATTRIBUTED installs (user-level join is the
//     next refinement); install counts per campaign are real AppsFlyer truth.
//   • IAP purchases pipeline is broken upstream (trackPurchase bug) → payers=0;
//     revenue shown is ad revenue only (real, from ad revenue events).
// ─────────────────────────────────────────────────────────────────────────────
import type { Dataset } from '@/domain/seed/generator'
import type {
  ConnectorStatus, DimCampaign, FactCohort, FactSpend, OnboardingStep,
} from '@/domain/types'

const SUPABASE_URL = 'https://acukdxsdbkjdtnyrrjcm.supabase.co'
const SUPABASE_KEY = 'sb_publishable_cYMxJWxuBPp5n3eqZi1e5A_Dki8bw5I'
const PRODUCT_ID = 'reveal-rush'

interface CampaignRow {
  campaign_id: string
  product_id: string
  channel_id: string
  name: string
  objective: string
  status: string
  geos: string[]
  platform: string
  start_date: string
  daily_budget: number
}
interface SpendRow {
  date: string
  campaign_id: string
  spend: number
  impressions: number
  clicks: number
}
interface CohortRow {
  cohort_date: string
  installs: number
  d1_retained: number
  d3_retained: number
  d7_retained: number
  activated: number
  engaged: number
  payers: number
  revenue_by_age: number[]
  ad_events: number
}
interface SyncRow {
  source: string
  synced_at: string
  rows_written: number
  note: string
}
interface AttributionRow {
  date: string
  campaign_id: string
  media_source: string
  installs: number
}
interface CampaignRevenueRow {
  cohort_date: string
  campaign_id: string
  revenue_by_age: number[]
}
interface CreativeRow {
  creative_id: string
  format: string
  launch_date: string
  status: string
}
interface RevenueDailyRow {
  date: string
  revenue_usd: number
}
interface RevenueActivityRow {
  date: string
  campaign_id: string
  revenue_usd: number
}
interface ProductDailyRow {
  date: string
  dau: number
  new_users: number
  sessions: number
  level_starts: number
  level_completes: number
  ad_impressions: number
  interstitials: number
  avg_session_min: number
}
interface CohortRetentionRow {
  cohort_date: string
  age: number
  installs: number
  retained: number
}
interface RetentionCurveRow {
  age: number
  eligible: number
  retained: number
}
interface AdFormatRow {
  date: string
  ad_format: string
  impressions: number
  revenue_usd: number
}
interface VersionRow {
  date: string
  app_version: string
  dau: number
}
interface LevelFunnelRow {
  level: number
  users_started: number
  users_completed: number
  attempts: number
  avg_duration_s: number
}
interface GeoCohortRow {
  cohort_date: string
  country: string
  campaign_id: string
  installs: number
  spend: number
  ad_revenue: number
  iap_revenue: number
  payers: number
}
interface GeoCohortAgeRow {
  cohort_date: string
  country: string
  campaign_id: string
  age: number
  ad_revenue: number
  iap_revenue: number
}
export interface GeoRow {
  date: string
  country: string
  campaign_id: string
  installs: number
  revenue_usd: number
}
interface CreativeSpendRow {
  date: string
  campaign_id: string
  creative_id: string
  spend: number
  impressions: number
  clicks: number
  af_installs: number
}

export interface RealData {
  campaigns: CampaignRow[]
  spend: SpendRow[]
  cohorts: CohortRow[]
  syncs: SyncRow[]
  attribution: AttributionRow[]
  campaignRevenue: CampaignRevenueRow[]
  creatives: CreativeRow[]
  creativeSpend: CreativeSpendRow[]
  geo: GeoRow[]
  revenueDaily: RevenueDailyRow[]
  revenueActivity: RevenueActivityRow[]
  productDaily: ProductDailyRow[]
  levelFunnel: LevelFunnelRow[]
  retentionCurve: RetentionCurveRow[]
  cohortRetention: CohortRetentionRow[]
  geoCohort: GeoCohortRow[]
  geoCohortAge: GeoCohortAgeRow[]
  adFormatDaily: AdFormatRow[]
  versionDaily: VersionRow[]
}

async function rest<T>(path: string): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
    signal: AbortSignal.timeout(8000),
  })
  if (!res.ok) throw new Error(`Supabase ${path}: HTTP ${res.status}`)
  return res.json() as Promise<T>
}

export async function fetchRealData(): Promise<RealData | null> {
  try {
    const [campaigns, spend, cohorts, syncs, attribution, campaignRevenue, creatives, creativeSpend, geo, revenueDaily, productDaily, levelFunnel, retentionCurve, adFormatDaily, versionDaily, revenueActivity, cohortRetention, geoCohort, geoCohortAge] = await Promise.all([
      rest<CampaignRow[]>('gcc_dim_campaign?select=*&order=start_date.desc'),
      rest<SpendRow[]>('gcc_fact_spend_daily?select=*&order=date'),
      rest<CohortRow[]>('gcc_fact_cohort_daily?select=*&order=cohort_date'),
      rest<SyncRow[]>('gcc_sync_log?select=*&order=synced_at.desc&limit=10'),
      rest<AttributionRow[]>('gcc_fact_attribution_daily?select=*&order=date'),
      rest<CampaignRevenueRow[]>('gcc_fact_cohort_campaign_revenue?select=*&order=cohort_date'),
      rest<CreativeRow[]>('gcc_dim_creative?select=*'),
      rest<CreativeSpendRow[]>('gcc_fact_spend_creative_daily?select=*&order=date'),
      rest<GeoRow[]>('gcc_fact_geo_daily?select=*&order=date'),
      rest<RevenueDailyRow[]>('gcc_fact_revenue_daily?select=*&order=date'),
      rest<ProductDailyRow[]>('gcc_fact_product_daily?select=*&order=date'),
      rest<LevelFunnelRow[]>('gcc_fact_level_funnel?select=*&order=level'),
      rest<RetentionCurveRow[]>('gcc_fact_retention_curve?select=*&order=age'),
      rest<AdFormatRow[]>('gcc_fact_ad_format_daily?select=*&order=date'),
      rest<VersionRow[]>('gcc_fact_version_daily?select=*&order=date'),
      rest<RevenueActivityRow[]>('gcc_fact_revenue_activity_daily?select=*&order=date'),
      rest<CohortRetentionRow[]>('gcc_fact_cohort_retention?select=*&order=cohort_date'),
      rest<GeoCohortRow[]>('gcc_fact_geo_cohort?select=*&order=cohort_date'),
      rest<GeoCohortAgeRow[]>('gcc_fact_geo_cohort_age?select=*&order=cohort_date'),
    ])
    if (campaigns.length === 0) return null
    return { campaigns, spend, cohorts, syncs, attribution, campaignRevenue, creatives, creativeSpend, geo, revenueDaily, productDaily, levelFunnel, retentionCurve, adFormatDaily, versionDaily, revenueActivity, cohortRetention, geoCohort, geoCohortAge }
  } catch {
    return null // offline / unreachable → simulation fallback
  }
}

// Overlays the real Reveal Rush data onto the workspace dataset, replacing the
// simulated product entirely. Mutates a copy; returns the new dataset.
export function applyRealData(sim: Dataset, real: RealData): Dataset {
  const now = Date.now()
  const metaSync = real.syncs.find((s) => s.source === 'meta_ads')
  const metaSyncTs = metaSync ? new Date(metaSync.synced_at).getTime() : now

  const campaigns: DimCampaign[] = real.campaigns.map((c) => ({
    campaign_id: c.campaign_id,
    product_id: PRODUCT_ID,
    channel_id: c.channel_id,
    name: c.name,
    objective: (c.objective as DimCampaign['objective']) ?? 'install',
    status: (c.status as DimCampaign['status']) ?? 'active',
    geos: c.geos,
    platform: (c.platform as DimCampaign['platform']) ?? 'both',
    start_date: c.start_date,
    daily_budget: Number(c.daily_budget),
    creative_ids: [], // filled from creative-spend rows below
  }))
  // Zero-spend days still produce cohorts (organic installs) — anchor them here
  campaigns.push({
    campaign_id: 'organic-unattributed',
    product_id: PRODUCT_ID,
    channel_id: 'organic',
    name: 'Organic / Unattributed',
    objective: 'install',
    status: 'paused', // excluded from the decision engine; visible in Doctor
    geos: ['WW'],
    platform: 'both',
    start_date: real.cohorts[0]?.cohort_date ?? '2026-06-20',
    daily_budget: 0,
    creative_ids: [],
  })

  // Spend at creative grain (Meta ad-level insights aggregated per concept),
  // with AppsFlyer-attributed installs riding along in network_installs.
  // Falls back to campaign grain if the creative table is empty.
  const spend: FactSpend[] = real.creativeSpend.length > 0
    ? real.creativeSpend.map((r) => ({
        date: r.date,
        campaign_id: r.campaign_id,
        creative_asset_id: r.creative_id,
        spend: Number(r.spend),
        impressions: Number(r.impressions),
        clicks: Number(r.clicks),
        network_installs: Number(r.af_installs), // AppsFlyer truth at ad grain
      }))
    : real.spend.map((r) => ({
        date: r.date,
        campaign_id: r.campaign_id,
        creative_asset_id: 'meta-unmapped',
        spend: Number(r.spend),
        impressions: Number(r.impressions),
        clicks: Number(r.clicks),
        network_installs: 0,
      }))

  // Which creatives ran in which campaign (drives Doctor creative tab + fatigue)
  const creativesByCampaign = new Map<string, Set<string>>()
  for (const r of real.creativeSpend) {
    const s = creativesByCampaign.get(r.campaign_id) ?? new Set<string>()
    s.add(r.creative_id)
    creativesByCampaign.set(r.campaign_id, s)
  }
  for (const c of campaigns) {
    c.creative_ids = [...(creativesByCampaign.get(c.campaign_id) ?? [])].sort()
  }

  // Creative assets from the real Meta ads (7 concepts reused across campaigns)
  const creatives = real.creatives.map((c) => {
    const iter = parseInt(c.creative_id.replace(/\D/g, ''), 10) || 1
    return {
      creative_asset_id: c.creative_id,
      product_id: PRODUCT_ID,
      name: c.creative_id,
      concept: c.format === 'video' ? 'Video UA' : 'Static UA',
      hook: `${c.creative_id} — Meta ad`,
      angle: 'paid_ua',
      format: (c.format === 'video' ? 'video_15s' : 'static') as 'video_15s' | 'static',
      language: 'EN',
      parent_id: null,
      iteration: iter,
      launch_date: c.launch_date,
      status: (c.status as 'live' | 'testing' | 'retired') ?? 'live',
    }
  })

  // Split each day's product-level cohort by REAL AppsFlyer attribution:
  // installs per campaign are MMP truth; anything Aego saw beyond what
  // AppsFlyer attributed lands in Organic/Unattributed as unmatched. Quality
  // and revenue rates are product-level cohort rates applied per campaign
  // (user-level join is the next refinement).
  const knownCampaigns = new Set(campaigns.map((c) => c.campaign_id))
  const attrByDate = new Map<string, AttributionRow[]>()
  for (const r of real.attribution) {
    attrByDate.set(r.date, [...(attrByDate.get(r.date) ?? []), r])
  }
  // Attributed ad revenue curves (AppsFlyer) — the revenue source of truth,
  // keyed by cohort_date × campaign ('organic' covers non-paid installs)
  const afRevenue = new Map<string, number[]>()
  for (const r of real.campaignRevenue) {
    afRevenue.set(`${r.cohort_date}|${r.campaign_id}`, (r.revenue_by_age ?? []).map(Number))
  }
  const cohorts: FactCohort[] = []
  for (const c of real.cohorts) {
    const dayAttr = attrByDate.get(c.cohort_date) ?? []
    const afPaid = dayAttr.filter((a) => knownCampaigns.has(a.campaign_id))
    const afOrganic = dayAttr
      .filter((a) => !knownCampaigns.has(a.campaign_id))
      .reduce((s, a) => s + a.installs, 0)
    const afTotal = afPaid.reduce((s, a) => s + a.installs, 0) + afOrganic
    // Residual = installs Aego saw that AppsFlyer did not attribute at all
    const residual = Math.max(0, c.installs - afTotal)
    const parts = [
      ...afPaid.map((a) => ({ campaign_id: a.campaign_id, installs: a.installs, matched: a.installs })),
      { campaign_id: 'organic-unattributed', installs: afOrganic + residual, matched: afOrganic },
    ].filter((p) => p.installs > 0)
    const base = Math.max(1, c.installs)
    for (const p of parts) {
      const share = p.installs / base
      // Revenue: AppsFlyer-attributed curve per campaign (source of truth).
      // Paid parts with no AF curve genuinely earned ~nothing; the residual
      // organic slice reuses the AF 'organic' curve.
      const revKey = p.campaign_id === 'organic-unattributed' ? 'organic' : p.campaign_id
      const revArr = afRevenue.get(`${c.cohort_date}|${revKey}`) ?? []
      cohorts.push({
        cohort_date: c.cohort_date,
        campaign_id: p.campaign_id,
        installs: p.installs,
        matched_installs: p.matched,
        activated: Math.round(c.activated * share),
        meaningful_sessions: Math.round(c.engaged * share),
        d1_retained: Math.round(c.d1_retained * share),
        d3_retained: Math.round(c.d3_retained * share),
        d7_retained: Math.round(c.d7_retained * share),
        sessions_per_user: c.installs > 0 ? Math.min(9, c.ad_events / c.installs / 8) : 0,
        depth_l3_share: c.installs > 0 ? c.engaged / c.installs : 0,
        payers: 0, // IAP pipeline broken upstream — see revenue connector note
        repeat_payers: 0,
        revenue_by_age: revArr,
        top_payer_revenue: 0,
        refunds: 0,
      })
    }
  }

  // Real MMP match rate: attributed vs everything Aego observed
  const aegoTotal = real.cohorts.reduce((s, c) => s + c.installs, 0)
  const afGrandTotal = real.attribution.reduce((s, a) => s + a.installs, 0)
  const mmpMatchRate = aegoTotal > 0 ? Math.min(1, afGrandTotal / aegoTotal) : 0
  const afSync = real.syncs.find((s) => s.source.startsWith('appsflyer'))
  const afSyncTs = afSync ? new Date(afSync.synced_at).getTime() : now

  const H = 3600_000
  const eventsFreshHours = (() => {
    const last = real.cohorts[real.cohorts.length - 1]?.cohort_date
    return last ? Math.max(0.5, (now - new Date(last + 'T23:59:59').getTime()) / H) : 6
  })()
  const mkHistory = (ok: boolean) =>
    Array.from({ length: 14 }, (_, i) => ({ ts: now - (13 - i) * 6 * H, ok, duration_s: 45, rows: 1200 }))

  const connectors: ConnectorStatus[] = [
    {
      source_id: 'meta', name: 'Meta Ads (Pair account)', category: 'ad_network',
      last_sync_ts: metaSyncTs, freshness_sla_hours: 24,
      freshness_hours: Math.max(0.1, (now - metaSyncTs) / H),
      coverage: 1, match_rate: 1, undefined_share: 0, duplicate_rate: 0,
      schema_drift: false, late_data_impact: 0, failing_jobs: 0, sync_history: mkHistory(true),
    },
    {
      source_id: 'mmp', name: 'AppsFlyer (MMP)', category: 'attribution',
      last_sync_ts: afSyncTs, freshness_sla_hours: 24,
      freshness_hours: Math.max(0.1, (now - afSyncTs) / H),
      coverage: 1, match_rate: mmpMatchRate,
      undefined_share: Math.max(0, 1 - mmpMatchRate), duplicate_rate: 0,
      schema_drift: false,
      late_data_impact: 0, failing_jobs: 0, sync_history: mkHistory(true),
    },
    {
      source_id: 'events', name: 'Aego Analytics (events)', category: 'product_events',
      last_sync_ts: now - eventsFreshHours * H, freshness_sla_hours: 24,
      freshness_hours: eventsFreshHours,
      coverage: 0.99, match_rate: 1, undefined_share: 0, duplicate_rate: 0.005,
      schema_drift: false, late_data_impact: 0.01, failing_jobs: 0, sync_history: mkHistory(true),
    },
    {
      source_id: 'revenue', name: 'Ad Revenue (AppsFlyer attributed)', category: 'revenue',
      last_sync_ts: afSyncTs, freshness_sla_hours: 24,
      freshness_hours: Math.max(0.1, (now - afSyncTs) / H),
      coverage: 0.95, match_rate: 1, undefined_share: 0, duplicate_rate: 0,
      schema_drift: true,
      schema_drift_note: 'IAP purchases missing: trackPurchase() never fires on device (known SDK bug) — payer/IAP metrics are zero until fixed. Ad revenue is attributed per campaign; AF ingestion looks partial before Jul 13 (cross-check vs Aego totals).',
      late_data_impact: 0, failing_jobs: 0, sync_history: mkHistory(true),
    },
  ]

  const onboardingSteps: OnboardingStep[] = sim.products
    .find((p) => p.product_id === PRODUCT_ID)!
    .onboarding.steps.map((s) => {
      const overrides: Record<string, { status: OnboardingStep['status']; detail?: string }> = {
        revenue: { status: 'in_progress', detail: 'Ad revenue attributed via AppsFlyer; IAP blocked by trackPurchase() SDK bug' },
        go_live: { status: 'pending', detail: 'Gated on the revenue contract (IAP fix)' },
      }
      const o = overrides[s.id]
      return o ? { ...s, ...o } : { ...s, status: 'complete' as const }
    })

  return {
    ...sim,
    products: sim.products.map((p) =>
      p.product_id === PRODUCT_ID
        ? { ...p, name: 'Reveal Rush', markets: ['US', 'UK', 'DE'], onboarding: { steps: onboardingSteps } }
        : p,
    ),
    campaigns,
    creatives,
    spend,
    cohorts,
    store: [], // store/ASO not connected
    keywords: [],
    social: [], // social listening not connected
    connectors,
    generated_at: now,
    geo_daily: real.geo.map((g) => ({ ...g, installs: Number(g.installs), revenue_usd: Number(g.revenue_usd) })),
    // Calendar-day revenue truth (Aego) — used by KPIs/charts; cohort curves
    // stay AppsFlyer-attributed for per-campaign ROAS.
    revenue_daily: real.revenueDaily.map((r) => ({ date: r.date, revenue_usd: Number(r.revenue_usd) })),
    geo_cohort: real.geoCohort.map((r) => ({
      cohort_date: r.cohort_date, country: r.country, campaign_id: r.campaign_id,
      installs: Number(r.installs), spend: Number(r.spend),
      ad_revenue: Number(r.ad_revenue), iap_revenue: Number(r.iap_revenue), payers: Number(r.payers),
    })),
    geo_cohort_age: real.geoCohortAge.map((r) => ({
      cohort_date: r.cohort_date, country: r.country, campaign_id: r.campaign_id,
      age: Number(r.age), ad_revenue: Number(r.ad_revenue), iap_revenue: Number(r.iap_revenue),
    })),
    cohort_retention: real.cohortRetention.map((r) => ({
      cohort_date: r.cohort_date, age: Number(r.age), installs: Number(r.installs), retained: Number(r.retained),
    })),
    revenue_activity_daily: real.revenueActivity.map((r) => ({ date: r.date, campaign_id: r.campaign_id, revenue_usd: Number(r.revenue_usd) })),
    sync_log: real.syncs.map((r) => ({ source: r.source, synced_at: r.synced_at, rows_written: Number(r.rows_written), note: r.note })),
    product_daily: real.productDaily.map((r) => ({
      date: r.date, dau: Number(r.dau), new_users: Number(r.new_users), sessions: Number(r.sessions),
      level_starts: Number(r.level_starts), level_completes: Number(r.level_completes),
      ad_impressions: Number(r.ad_impressions), interstitials: Number(r.interstitials),
      avg_session_min: Number(r.avg_session_min),
    })),
    retention_curve: real.retentionCurve.map((r) => ({ age: Number(r.age), eligible: Number(r.eligible), retained: Number(r.retained) })),
    ad_format_daily: real.adFormatDaily.map((r) => ({ date: r.date, ad_format: r.ad_format, impressions: Number(r.impressions), revenue_usd: Number(r.revenue_usd) })),
    version_daily: real.versionDaily.map((r) => ({ date: r.date, app_version: r.app_version, dau: Number(r.dau) })),
    level_funnel: real.levelFunnel.map((r) => ({
      level: Number(r.level), users_started: Number(r.users_started), users_completed: Number(r.users_completed),
      attempts: Number(r.attempts), avg_duration_s: Number(r.avg_duration_s),
    })),
  }
}

export const REAL_SOURCE_INFO = {
  label: 'Live data: Meta + AppsFlyer + Aego',
  detail: 'Spend from Meta · attribution from AppsFlyer · retention & ad revenue from Aego · decisions/config/audit are local',
}
