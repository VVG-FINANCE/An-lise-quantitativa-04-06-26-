import { mean, std, percentile } from "./statistics";

export interface MonteCarloParams {
  tpPips: number;
  slPips: number;
  horizon: number;
  paths: number;
  regime?: string;  // Phase 8: regime-conditional sampling bucket
}

export interface MonteCarloResult {
  probTakeProfit: number;
  probStopLoss: number;
  probNeutral: number;
  expectedReturn: number;
  paths: number;
  horizon: number;
  tpPips: number;
  slPips: number;
  percentiles: {
    p5: number;
    p25: number;
    p50: number;
    p75: number;
    p95: number;
  };
  timestamp: number;
}

function sampleReturn(returns: number[], rng: () => number): number {
  const idx = Math.floor(rng() * returns.length);
  return returns[idx];
}

// Phase 8 (Consolidated): Regime-conditional return pool.
// CRITICAL FIX: The original RANGE_COMPRESSION filter (|r| <= q75) kept only the SMALLEST
// returns, making TP unreachable (P(TP) → 0). Fix: use above-median filter for TRENDING
// and only strip the extreme top-5% outliers for RANGE to preserve realistic path reach.
function buildRegimePool(returns: number[], regime?: string): number[] {
  if (!regime || returns.length < 40) return returns;

  const sortedAbs = [...returns].sort((a, b) => Math.abs(a) - Math.abs(b));
  const q50 = sortedAbs[Math.floor(sortedAbs.length * 0.50)]; // median absolute return
  const q75 = sortedAbs[Math.floor(sortedAbs.length * 0.75)];
  const q95 = sortedAbs[Math.floor(sortedAbs.length * 0.95)];

  if (regime === "TRENDING_EXPANSION" || regime === "trending" || regime === "TRENDING_COMPRESSION") {
    // Keep above-median-magnitude returns — sustained directional moves dominate trending environments
    const pool = returns.filter((r) => Math.abs(r) >= q50);
    return pool.length >= 10 ? pool : returns;
  }
  if (regime === "RANGE_COMPRESSION" || regime === "mean_reverting") {
    // Exclude only extreme outliers (top 5%) — preserves realistic TP reach while
    // reducing the influence of black-swan spikes in a consolidation environment.
    // Previous bug: kept only |r| <= q75 which made P(TP) = 0 for any TP > 5 pips.
    const pool = returns.filter((r) => Math.abs(r) <= q95);
    return pool.length >= 10 ? pool : returns;
  }
  if (regime === "RANGE_EXPANSION") {
    // Full pool — range expansion has mixed-magnitude returns, no filtering needed
    return returns;
  }
  if (regime === "REVERSAL_ZONE") {
    // Keep extreme returns only — reversal environment is spike-driven (unchanged)
    const pool = returns.filter((r) => Math.abs(r) >= q75);
    return pool.length >= 10 ? pool : returns;
  }
  return returns;
}

function seededRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) & 0xffffffff;
    return (s >>> 0) / 4294967296;
  };
}

export function runMonteCarlo(
  logReturns: number[],
  currentPrice: number,
  params: MonteCarloParams
): MonteCarloResult {
  const { tpPips, slPips, horizon, paths, regime } = params;

  const PIP = 0.0001;
  const tpDistance = tpPips * PIP;
  const slDistance = slPips * PIP;

  if (logReturns.length < 10) {
    return {
      probTakeProfit: 0.5,
      probStopLoss: 0.5,
      probNeutral: 0,
      expectedReturn: 0,
      paths,
      horizon,
      tpPips,
      slPips,
      percentiles: { p5: -slPips, p25: -slPips / 2, p50: 0, p75: tpPips / 2, p95: tpPips },
      timestamp: Date.now(),
    };
  }

  // Phase 8: use regime-conditional return pool
  const returnPool = buildRegimePool(logReturns, regime);

  // Seed blends timestamp + params so same-millisecond calls with different params diverge
  const paramHash = Math.round((tpPips * 1000 + slPips * 100 + horizon * 10 + paths) * 1.61803398875);
  const rng = seededRandom((Date.now() ^ paramHash) & 0xffffffff);

  let tpCount = 0;
  let slCount = 0;
  let neutralCount = 0;
  const finalReturnsInPips: number[] = [];

  for (let p = 0; p < paths; p++) {
    let price = currentPrice;
    let hit: "tp" | "sl" | "neutral" = "neutral";

    for (let t = 0; t < horizon; t++) {
      const r = sampleReturn(returnPool, rng);
      price = price * Math.exp(r);

      const delta = price - currentPrice;

      if (delta >= tpDistance) {
        hit = "tp";
        break;
      }
      if (delta <= -slDistance) {
        hit = "sl";
        break;
      }
    }

    if (hit === "tp") tpCount++;
    else if (hit === "sl") slCount++;
    else neutralCount++;

    const finalDeltaPips = ((price - currentPrice) / PIP);
    finalReturnsInPips.push(finalDeltaPips);
  }

  const expectedReturn = finalReturnsInPips.reduce((a, b) => a + b, 0) / paths;

  return {
    probTakeProfit: tpCount / paths,
    probStopLoss: slCount / paths,
    probNeutral: neutralCount / paths,
    expectedReturn,
    paths,
    horizon,
    tpPips,
    slPips,
    percentiles: {
      p5: percentile(finalReturnsInPips, 5),
      p25: percentile(finalReturnsInPips, 25),
      p50: percentile(finalReturnsInPips, 50),
      p75: percentile(finalReturnsInPips, 75),
      p95: percentile(finalReturnsInPips, 95),
    },
    timestamp: Date.now(),
  };
}
