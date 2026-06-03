---
name: QuantFX Architecture
description: Stack, service layout, and startup sequence for the quantitative Forex simulator
---

## Stack
- pnpm monorepo, Node 24, TypeScript 5.9, Express 5
- No PostgreSQL — all data in-memory via priceBuffer.ts
- Data source: Binance public API (EURUSDT, 1m klines → EUR/USD)

## Services
- API server: `artifacts/api-server`, port 8080, proxy path `/api`
- Dashboard: `artifacts/forex-dashboard`, port 22059, proxy path `/`
- Shared libs: `lib/api-spec` (OpenAPI), `lib/api-zod` (Zod schemas), `lib/api-client-react` (React Query hooks)

## Startup Sequence
1. `bootstrapPriceBuffer()` — fetches 10,000 M1 candles from Binance
2. `runHistoricalReplay()` — pre-populates signalHistory with ~100-150 simulated trades and outcomes
3. `trainMLModel()` — trains logistic regression on the 10,000 bar return series
4. `startPriceBuffer()` — begins 3s live price polling

## Key Files
- `artifacts/api-server/src/lib/priceBuffer.ts` — bootstrap + live polling coordinator
- `artifacts/api-server/src/lib/adaptiveSignalEngine.ts` — 26-layer signal orchestrator (main entry)
- `artifacts/api-server/src/routes/system.ts` — includes /system/audit endpoint

**Why:** No DB needed; all state in-memory. After restart, re-bootstrap from Binance re-populates everything in ~30s.
