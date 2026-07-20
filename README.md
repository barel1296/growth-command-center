# Marketing Growth Command Center

A decision operating system for growth teams — built end-to-end from the greenfield
specification (`marketing_growth_command_center_greenfield_full_spec_en`). Not a dashboard:
data flows through a **Data Quality Gate**, a layered **Decision Engine** turns certified
metrics into explained recommendations, every approval lands in an auditable **Decision
Ledger**, and read-only **AI agents** answer questions with cited evidence.

## Run

```bash
npm install
npm run dev      # http://localhost:5273
npm run build    # production build (tsc + vite)
```

## Screens (spec §16)

| Route | Screen |
|---|---|
| `/` | Main Command Center — KPIs, data health, spend/revenue trend, decisions, campaign portfolio |
| `/war-room` | War Room — alert lifecycle, severity, SLA, dedupe, owners |
| `/fresh` | Fresh Campaign Monitor — age 0–7 campaigns, evidence-accrual bars, watch windows |
| `/doctor/:id` | Campaign Doctor — Media / User Quality / Monetization / Creative / Store / Data tabs |
| `/queue` | Recommendation Queue — priority-ordered, full approval workflow |
| `/ledger/:id` | Decision Ledger — decisions, outcomes, post-reviews, history |
| `/creative/:id` | Creative Intelligence — concepts, fatigue, lineage, geo fit |
| `/organic` | Store & ASO + Social & Trend intelligence |
| `/tracking/:id` | Tracking Health Center — connector gates, sync logs |
| `/copilot` | Copilot Console — agent answers with claim/evidence/confidence/limitations |
| `/settings/:tab` | Thresholds (versioned) · Config History (rollback) · Team & RBAC · Audit · Products & Onboarding · Workspace |

## Architecture

```
src/domain/         Canonical data model, versioned config, engines
  seed/generator.ts   SIMULATED data source (deterministic, narrative-driven)
  metrics/compute.ts  Semantic metrics layer (certified computation, explicit join grains)
  quality/gate.ts     Data Quality Gate — red blocks business decisions (spec §13)
  decision/engine.ts  Rule → score → forecast → recommendation → governance (spec §14)
  alerts/engine.ts    Alert derivation with severity/SLA/dedupe (spec §18)
  forecast/ltv.ts     Power-law curve fit + maturity-corrected D30 projection (spec §19)
  agents/copilot.ts   Read-only agents; answers carry evidence or say "not enough info" (spec §15)
src/api/backend.ts  API contract + simulated implementation. Facts are simulated;
                    workspace state (decisions, ledger, alerts, config versions,
                    audit, onboarding, session) is real and persisted to localStorage.
src/state/          Zustand stores — RBAC-checked actions, audit logging, undo
src/components/     Design system (Cards, pills, stage lights, DataTable, charts, modals)
src/screens/        The 11 product surfaces
```

**Swapping in a real backend:** implement the shapes in `src/domain/types.ts` and replace
`src/api/backend.ts`; everything downstream (metrics, gate, engine, UI) is source-agnostic.

## Notable behaviors

- **No decision on red data** — the gate routes blocked slices to Fix Tracking tasks.
- **High-risk approvals** require a written rationale + double-confirm; decisions support undo.
- **Threshold edits create immutable config versions**, re-run the engine live, and roll back
  as a *new* version (audit preserved). All thresholds are managed config — nothing hard-coded.
- **RBAC** enforced on every action (switch users from the avatar menu to demo it).
- **Whale detection** — headline ROAS above target is held when one payer distorts revenue.
- Deep links, refresh, and back/forward work on every drill-down (alerts, decisions,
  creatives, sources, settings tabs).
