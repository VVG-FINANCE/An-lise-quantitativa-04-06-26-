import { getLogReturns, getCandles } from "./priceBuffer";
import { computeAdaptiveRegime } from "./marketRegimeEngine";
import { mean, rollingStd, rsi } from "./statistics";
import { computeHurst } from "./hurst";

export interface HistoricalPattern {
  similarity: number;
  lookbackIndex: number;
  outcome: "up" | "down" | "sideways";
  returnNext20: number;
  regime: string;
}

export interface HistoricalPatternsResult {
  patterns: HistoricalPattern[];
  patternBias: number;
  patternConfidence: number;
  historicalEdge: "bullish" | "bearish" | "neutral";
  timestamp: number;
}

// Phase 9: Extended feature vector — normalized returns + regime/momentum/volatility/structure
function buildFeatureVector(
  returns: number[],
  index: number,
  window = 20
): number[] | null {
  if (index < window) return null;
  const slice = returns.slice(index - window, index);
  const m = mean(slice);
  const s = rollingStd(slice.length > 1 ? slice : [0], slice.length) || 1e-9;

  // Base: normalized return shape (20 dims)
  const normalized = slice.map((r) => (r - m) / s);

  // Hurst exponent (1 dim, range -1..1 mapped from 0..1)
  const hurstResult = computeHurst(slice);
  const hurstFeature = (hurstResult.hurstExponent - 0.5) * 4;

  // ATR proxy = rolling std of slice (1 dim, tanh scaled)
  const atrFeature = Math.tanh(s / 0.0005);

  // Volatility regime encoding (1 dim: high=1, normal=0, low=-1)
  const volFeature = s > 0.001 ? 1 : s < 0.0002 ? -1 : 0;

  // ADX momentum proxy (1 dim): sum of |r| / window
  const adxFeature = Math.tanh(slice.reduce((a, r) => a + Math.abs(r), 0) / window / 0.0005);

  // Momentum (1 dim): sum of last 5 vs first 5 returns
  const recentMom = slice.slice(-5).reduce((a, r) => a + r, 0);
  const earlyMom = slice.slice(0, 5).reduce((a, r) => a + r, 0);
  const momentumFeature = Math.tanh((recentMom - earlyMom) / 0.0005);

  // RSI-based structure (1 dim): overbought/oversold indicator
  const rsiVal = rsi(returns.slice(0, index), 14);
  const rsiFeature = (rsiVal - 50) / 50;

  // Price structure: count of sign changes (mean-reversion vs trend indicator)
  const signChanges = slice.filter((r, i) => i > 0 && Math.sign(r) !== Math.sign(slice[i - 1])).length;
  const structureFeature = (signChanges / window - 0.5) * 2;

  return [
    ...normalized,
    hurstFeature,
    atrFeature,
    volFeature,
    adxFeature,
    momentumFeature,
    rsiFeature,
    structureFeature,
  ];
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] ** 2;
    normB += b[i] ** 2;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function findHistoricalPatterns(topN = 5): HistoricalPatternsResult {
  const { returns } = getLogReturns();
  const regime = computeAdaptiveRegime();
  const now = Date.now();
  const WINDOW = 20;
  const HORIZON = 20;

  if (returns.length < WINDOW * 3) {
    return {
      patterns: [],
      patternBias: 0,
      patternConfidence: 0,
      historicalEdge: "neutral",
      timestamp: now,
    };
  }

  const currentFV = buildFeatureVector(returns, returns.length, WINDOW);
  if (!currentFV) {
    return {
      patterns: [],
      patternBias: 0,
      patternConfidence: 0,
      historicalEdge: "neutral",
      timestamp: now,
    };
  }

  const candidates: { sim: number; lookback: number; fwdReturn: number }[] = [];
  const step = 5;
  for (let i = WINDOW; i <= returns.length - HORIZON; i += step) {
    const fv = buildFeatureVector(returns, i, WINDOW);
    if (!fv) continue;
    const sim = cosineSimilarity(currentFV, fv);
    const fwdReturn = returns.slice(i, i + HORIZON).reduce((a, b) => a + b, 0);
    candidates.push({ sim, lookback: returns.length - i, fwdReturn });
  }

  candidates.sort((a, b) => b.sim - a.sim);
  const top = candidates.slice(0, topN);

  const patterns: HistoricalPattern[] = top.map((c) => {
    const outcome: "up" | "down" | "sideways" =
      c.fwdReturn > 0.0005
        ? "up"
        : c.fwdReturn < -0.0005
        ? "down"
        : "sideways";
    return {
      similarity: Math.max(0, Math.min(1, c.sim)),
      lookbackIndex: c.lookback,
      outcome,
      returnNext20: c.fwdReturn,
      regime: regime.regime,
    };
  });

  if (patterns.length === 0) {
    return {
      patterns: [],
      patternBias: 0,
      patternConfidence: 0,
      historicalEdge: "neutral",
      timestamp: now,
    };
  }

  const totalSim = patterns.reduce((a, p) => a + p.similarity, 0);
  const patternBias =
    totalSim > 0
      ? patterns.reduce((a, p) => a + p.returnNext20 * p.similarity, 0) / totalSim
      : 0;
  const avgSim = totalSim / patterns.length;
  const patternConfidence = Math.min(0.9, avgSim * (returns.length / 1000));
  const historicalEdge: "bullish" | "bearish" | "neutral" =
    patternBias > 0.0003 ? "bullish" : patternBias < -0.0003 ? "bearish" : "neutral";

  return {
    patterns,
    patternBias,
    patternConfidence,
    historicalEdge,
    timestamp: now,
  };
}
