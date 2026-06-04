import { getLogReturns, getCandles } from "./priceBuffer";
import {
  getM5Candles,
  getM15Candles,
  getH1Candles,
} from "./timeframeEngine";
import { computeHurst } from "./hurst";
import { runMonteCarlo } from "./montecarlo";
import { computeVolatilityAnalysis } from "./analysisEngine";
import { computeAdaptiveRegime, type AdaptiveRegimeType } from "./marketRegimeEngine";
import { mean, rsi, rollingStd } from "./statistics";
import type { OhlcCandle } from "./persistence";

export interface ExpertVote {
  expertId: string;
  expertName: string;
  direction: "long" | "short" | "neutral";
  confidence: number;
  signal: number;
  weight: number;
  evidence: string;
}

export interface ExpertVoteList {
  votes: ExpertVote[];
  regime: string;
  totalExperts: number;
  longVotes: number;
  shortVotes: number;
  neutralVotes: number;
  timestamp: number;
}

// ─── Default weights per regime ───────────────────────────────────────────────
const REGIME_WEIGHTS: Record<AdaptiveRegimeType, Record<string, number>> = {
  TRENDING_EXPANSION: {
    rsi: 0.10,
    momentum: 0.25,
    hurst: 0.25,
    volatility: 0.10,
    montecarlo: 0.15,
    structure: 0.10,
    multitf: 0.05,
  },
  TRENDING_COMPRESSION: {
    rsi: 0.10,
    momentum: 0.20,
    hurst: 0.20,
    volatility: 0.15,
    montecarlo: 0.15,
    structure: 0.15,
    multitf: 0.05,
  },
  RANGE_EXPANSION: {
    rsi: 0.25,
    momentum: 0.10,
    hurst: 0.15,
    volatility: 0.20,
    montecarlo: 0.15,
    structure: 0.10,
    multitf: 0.05,
  },
  RANGE_COMPRESSION: {
    rsi: 0.25,
    momentum: 0.10,
    hurst: 0.15,
    volatility: 0.10,
    montecarlo: 0.20,
    structure: 0.15,
    multitf: 0.05,
  },
  REVERSAL_ZONE: {
    rsi: 0.20,
    momentum: 0.10,
    hurst: 0.10,
    volatility: 0.20,
    montecarlo: 0.15,
    structure: 0.20,
    multitf: 0.05,
  },
};

// ─── Expert 1: RSI ────────────────────────────────────────────────────────────
function rsiExpert(returns: number[], regime: AdaptiveRegimeType, weight: number): ExpertVote {
  const rsiVal = rsi(returns, 14);
  let signal = 0;
  let direction: "long" | "short" | "neutral" = "neutral";
  let evidence = "";

  if (rsiVal < 30) {
    signal = (30 - rsiVal) / 30;
    direction = "long";
    evidence = `RSI ${rsiVal.toFixed(1)} — oversold (<30), mean-reversion buy`;
  } else if (rsiVal > 70) {
    signal = -((rsiVal - 70) / 30);
    direction = "short";
    evidence = `RSI ${rsiVal.toFixed(1)} — overbought (>70), mean-reversion sell`;
  } else if (rsiVal < 45 && regime.startsWith("TRENDING")) {
    signal = (45 - rsiVal) / 45 * 0.5;
    direction = "long";
    evidence = `RSI ${rsiVal.toFixed(1)} — pullback in trend, mild long`;
  } else if (rsiVal > 55 && regime.startsWith("TRENDING")) {
    signal = -((rsiVal - 55) / 45 * 0.5);
    direction = "short";
    evidence = `RSI ${rsiVal.toFixed(1)} — overbought in trend, mild short`;
  } else {
    evidence = `RSI ${rsiVal.toFixed(1)} — neutral zone`;
  }

  const confidence = Math.min(0.95, Math.abs(signal) * 1.2);
  return {
    expertId: "rsi",
    expertName: "RSI Expert",
    direction,
    confidence,
    signal,
    weight,
    evidence,
  };
}

// ─── Expert 2: Momentum ───────────────────────────────────────────────────────
function momentumExpert(returns: number[], regime: AdaptiveRegimeType, weight: number): ExpertVote {
  if (returns.length < 20) {
    return {
      expertId: "momentum",
      expertName: "Momentum Expert",
      direction: "neutral",
      confidence: 0,
      signal: 0,
      weight,
      evidence: "Insufficient data",
    };
  }
  const mom5 = returns.slice(-5).reduce((a, b) => a + b, 0);
  const mom10 = returns.slice(-10).reduce((a, b) => a + b, 0);
  const mom20 = returns.slice(-20).reduce((a, b) => a + b, 0);
  const aligned =
    (mom5 > 0 && mom10 > 0 && mom20 > 0) ||
    (mom5 < 0 && mom10 < 0 && mom20 < 0);
  const direction5 = Math.sign(mom5);
  const strength = Math.min(1, (Math.abs(mom5) + Math.abs(mom10) * 0.5) / 0.003);
  const signal = direction5 * strength * (aligned ? 1.0 : 0.4);
  const direction: "long" | "short" | "neutral" =
    signal > 0.1 ? "long" : signal < -0.1 ? "short" : "neutral";
  const evidence = `Mom5=${(mom5 * 10000).toFixed(2)}bp, Mom10=${(mom10 * 10000).toFixed(2)}bp, aligned=${aligned}`;
  return {
    expertId: "momentum",
    expertName: "Momentum Expert",
    direction,
    confidence: Math.min(0.9, Math.abs(signal)),
    signal,
    weight,
    evidence,
  };
}

// ─── Expert 3: Hurst ──────────────────────────────────────────────────────────
function hurstExpert(returns: number[], regime: AdaptiveRegimeType, weight: number): ExpertVote {
  const h = computeHurst(returns);
  const H = h.hurstExponent;
  const mom = returns.slice(-5).reduce((a, b) => a + b, 0);
  let signal = 0;
  let direction: "long" | "short" | "neutral" = "neutral";
  let evidence = "";

  // Consolidated Phase 10: threshold raised from 0.55 → 0.60 to match marketRegimeEngine
  if (H > 0.60) {
    signal = Math.sign(mom) * (H - 0.5) * 2;
    direction = signal > 0 ? "long" : signal < 0 ? "short" : "neutral";
    evidence = `H=${H.toFixed(3)} (trending) — follow momentum direction`;
  } else if (H < 0.45) {
    signal = -Math.sign(mom) * (0.5 - H) * 2;
    direction = signal > 0 ? "long" : signal < 0 ? "short" : "neutral";
    evidence = `H=${H.toFixed(3)} (mean-reverting) — fade recent move`;
  } else {
    evidence = `H=${H.toFixed(3)} — neutral zone (0.45–0.60), no edge`;
  }

  return {
    expertId: "hurst",
    expertName: "Hurst Expert",
    direction,
    confidence: Math.min(0.9, h.regimeStrength * h.confidence),
    signal: Math.max(-1, Math.min(1, signal)),
    weight,
    evidence,
  };
}

// ─── Expert 4: Volatility ─────────────────────────────────────────────────────
function volatilityExpert(returns: number[], regime: AdaptiveRegimeType, weight: number): ExpertVote {
  const vol = computeVolatilityAnalysis();
  const atrPips = vol.atr;
  let signal = 0;
  let direction: "long" | "short" | "neutral" = "neutral";
  let evidence = "";

  // Signal magnitude scales with distance from "normal" volatility percentile
  const volExtremity = Math.abs(vol.volatilityPercentile - 0.5) * 2; // 0 at median, 1 at extremes

  if (vol.regime === "extreme") {
    evidence = `ATR=${atrPips.toFixed(1)}pips, vol pct=${(vol.volatilityPercentile * 100).toFixed(0)}% — extreme, stand aside`;
  } else if (vol.regime === "low" && regime === "TRENDING_EXPANSION") {
    // Low vol in expansion = compressed before breakout — scale signal by how compressed
    signal = 0.15 + 0.35 * (1 - vol.volatilityPercentile);
    direction = "long";
    evidence = `ATR=${atrPips.toFixed(1)}pips, low vol (pct=${(vol.volatilityPercentile * 100).toFixed(0)}%) in expansion — favorable entry`;
  } else if (vol.regime === "high" && (regime === "RANGE_EXPANSION" || regime === "REVERSAL_ZONE")) {
    const mom = returns.slice(-5).reduce((a, b) => a + b, 0);
    // High vol at extremes = fade with strength proportional to vol spike size
    const fadeStrength = 0.3 + 0.4 * volExtremity;
    signal = -Math.sign(mom) * fadeStrength;
    direction = signal > 0 ? "long" : signal < 0 ? "short" : "neutral";
    evidence = `ATR=${atrPips.toFixed(1)}pips, vol pct=${(vol.volatilityPercentile * 100).toFixed(0)}% — fade extremes (strength=${fadeStrength.toFixed(2)})`;
  } else {
    evidence = `ATR=${atrPips.toFixed(1)}pips, vol regime=${vol.regime} (pct=${(vol.volatilityPercentile * 100).toFixed(0)}%)`;
  }

  return {
    expertId: "volatility",
    expertName: "Volatility Expert",
    direction,
    confidence: Math.min(0.8, Math.abs(signal)),
    signal,
    weight,
    evidence,
  };
}

// ─── Expert 5: Monte Carlo ────────────────────────────────────────────────────
function monteCarloExpert(
  returns: number[],
  currentPrice: number,
  regime: AdaptiveRegimeType,
  weight: number,
  tpPips = 15,
  slPips = 10,
): ExpertVote {
  if (returns.length < 20) {
    return {
      expertId: "montecarlo",
      expertName: "Monte Carlo Expert",
      direction: "neutral",
      confidence: 0,
      signal: 0,
      weight,
      evidence: "Insufficient data",
    };
  }
  // Consolidated: pass regime for correct pool sampling + use regime-adaptive horizon.
  // Fixed 20-bar horizon was too short for EUR/USD M1 (expected move ~2.2 pips vs 15p TP).
  // Regime-adaptive horizon makes MC probabilities statistically meaningful.
  const mcHorizon =
    regime === "TRENDING_EXPANSION" ? 60 :
    regime === "TRENDING_COMPRESSION" ? 80 :
    regime === "RANGE_EXPANSION" ? 90 :
    regime === "REVERSAL_ZONE" ? 50 :
    120; // RANGE_COMPRESSION — slowest, needs more bars to reach TP
  const mc = runMonteCarlo(returns, currentPrice, {
    tpPips,
    slPips,
    horizon: mcHorizon,
    paths: 400,
    regime,
  });
  const edge = mc.probTakeProfit - mc.probStopLoss;
  const signal = Math.max(-1, Math.min(1, edge * 3));
  const direction: "long" | "short" | "neutral" =
    mc.probTakeProfit > 0.55 ? "long" : mc.probStopLoss > 0.55 ? "short" : "neutral";
  const evidence = `TP%=${(mc.probTakeProfit * 100).toFixed(0)}, SL%=${(mc.probStopLoss * 100).toFixed(0)}, E[R]=${mc.expectedReturn.toFixed(4)}`;
  return {
    expertId: "montecarlo",
    expertName: "Monte Carlo Expert",
    direction,
    confidence: Math.min(0.9, Math.abs(signal) * 0.8),
    signal,
    weight,
    evidence,
  };
}

// ─── Expert 6: Market Structure ───────────────────────────────────────────────
function structureExpert(candles: OhlcCandle[], regime: AdaptiveRegimeType, weight: number): ExpertVote {
  if (candles.length < 20) {
    return {
      expertId: "structure",
      expertName: "Structure Expert",
      direction: "neutral",
      confidence: 0,
      signal: 0,
      weight,
      evidence: "Insufficient data",
    };
  }
  const recent = candles.slice(-20);
  const highs = recent.map((c) => c.high);
  const lows = recent.map((c) => c.low);
  const maxHigh = Math.max(...highs);
  const minLow = Math.min(...lows);
  const current = recent[recent.length - 1].close;
  const range = maxHigh - minLow;
  if (range === 0) {
    return {
      expertId: "structure",
      expertName: "Structure Expert",
      direction: "neutral",
      confidence: 0,
      signal: 0,
      weight,
      evidence: "Zero range",
    };
  }
  const positionInRange = (current - minLow) / range;
  let signal = 0;
  let direction: "long" | "short" | "neutral" = "neutral";
  let evidence = "";

  if (regime.startsWith("TRENDING")) {
    const higherHighs =
      highs[highs.length - 1] > highs[highs.length - 5] &&
      highs[highs.length - 5] > highs[highs.length - 10];
    const lowerLows =
      lows[lows.length - 1] < lows[lows.length - 5] &&
      lows[lows.length - 5] < lows[lows.length - 10];
    if (higherHighs) {
      signal = 0.7;
      direction = "long";
      evidence = "Higher-highs structure — uptrend confirmed";
    } else if (lowerLows) {
      signal = -0.7;
      direction = "short";
      evidence = "Lower-lows structure — downtrend confirmed";
    } else {
      evidence = "No clear HH/LL pattern";
    }
  } else {
    if (positionInRange < 0.2) {
      signal = 0.6;
      direction = "long";
      evidence = `Price near range low (${(positionInRange * 100).toFixed(0)}%) — range buy`;
    } else if (positionInRange > 0.8) {
      signal = -0.6;
      direction = "short";
      evidence = `Price near range high (${(positionInRange * 100).toFixed(0)}%) — range sell`;
    } else {
      evidence = `Price mid-range (${(positionInRange * 100).toFixed(0)}%)`;
    }
  }

  return {
    expertId: "structure",
    expertName: "Structure Expert",
    direction,
    confidence: Math.min(0.85, Math.abs(signal)),
    signal,
    weight,
    evidence,
  };
}

// ─── Expert 7: Multi-Timeframe ────────────────────────────────────────────────
function multiTimeframeExpert(regime: AdaptiveRegimeType, weight: number): ExpertVote {
  const m5 = getM5Candles();
  const m15 = getM15Candles();
  const h1 = getH1Candles();

  if (m5.length < 5 || m15.length < 3) {
    return {
      expertId: "multitf",
      expertName: "Multi-TF Expert",
      direction: "neutral",
      confidence: 0.1,
      signal: 0,
      weight,
      evidence: "Insufficient higher-TF data",
    };
  }

  const m5Trend = m5[m5.length - 1].close > m5[m5.length - 5].close ? 1 : -1;
  const m15Trend = m15.length >= 3 ? (m15[m15.length - 1].close > m15[m15.length - 3].close ? 1 : -1) : 0;
  const h1Trend = h1.length >= 2 ? (h1[h1.length - 1].close > h1[h1.length - 2].close ? 1 : -1) : 0;

  const alignment = m5Trend + m15Trend + h1Trend;
  const signal = alignment / 3;
  const direction: "long" | "short" | "neutral" =
    alignment >= 2 ? "long" : alignment <= -2 ? "short" : "neutral";
  const evidence = `M5=${m5Trend > 0 ? "↑" : "↓"}, M15=${m15Trend > 0 ? "↑" : "↓"}, H1=${h1Trend > 0 ? "↑" : "↓"}, alignment=${alignment}/3`;
  return {
    expertId: "multitf",
    expertName: "Multi-TF Expert",
    direction,
    confidence: Math.abs(signal) * 0.85,
    signal,
    weight,
    evidence,
  };
}

// ─── Public API ───────────────────────────────────────────────────────────────
export function computeExpertVotes(tpPips?: number, slPips?: number): ExpertVoteList {
  const { returns } = getLogReturns();
  const candles = getCandles();
  const adaptiveRegime = computeAdaptiveRegime();
  const regime = adaptiveRegime.regime;
  const weights = REGIME_WEIGHTS[regime];
  const now = Date.now();

  const currentPrice =
    candles.length > 0 ? candles[candles.length - 1].close : 1.085;

  const votes: ExpertVote[] = [
    rsiExpert(returns, regime, weights.rsi),
    momentumExpert(returns, regime, weights.momentum),
    hurstExpert(returns, regime, weights.hurst),
    volatilityExpert(returns, regime, weights.volatility),
    monteCarloExpert(returns, currentPrice, regime, weights.montecarlo, tpPips, slPips),
    structureExpert(candles, regime, weights.structure),
    multiTimeframeExpert(regime, weights.multitf),
  ];

  const longVotes = votes.filter((v) => v.direction === "long").length;
  const shortVotes = votes.filter((v) => v.direction === "short").length;
  const neutralVotes = votes.filter((v) => v.direction === "neutral").length;

  return {
    votes,
    regime,
    totalExperts: votes.length,
    longVotes,
    shortVotes,
    neutralVotes,
    timestamp: now,
  };
}

export function getRegimeWeights(regime: AdaptiveRegimeType): Record<string, number> {
  return { ...REGIME_WEIGHTS[regime] };
}
