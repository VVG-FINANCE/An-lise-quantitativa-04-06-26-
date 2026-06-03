import {
  mean,
  std,
  skewness,
  kurtosis,
  rsi,
  currentDrawdown,
  garchVariance,
  annualizedVolatility,
  rollingStd,
  percentile,
} from "./statistics";
import { computeHurst } from "./hurst";
import { getLogReturns, getCandles } from "./priceBuffer";

export interface VolatilityAnalysis {
  rollingVolatility: number;
  garchVariance: number;
  historicalVolatility: number;
  volatilityPercentile: number;
  regime: "low" | "normal" | "high" | "extreme";
  atr: number;
  timestamp: number;
}

export interface RegimeClassification {
  regime: "trending" | "mean_reverting" | "volatile" | "stable";
  confidence: number;
  hurstContribution: number;
  volatilityContribution: number;
  description: string;
  tradingImplication: "trend_follow" | "range_trade" | "reduce_size" | "wait";
  timestamp: number;
}

export interface FeatureVector {
  momentum5: number;
  momentum10: number;
  rsi14: number;
  volatility10: number;
  drawdown: number;
  returnMean: number;
  returnStd: number;
  zScore: number;
  timestamp: number;
}

export interface BayesianResult {
  prior: number;
  likelihood: number;
  posterior: number;
  signalStrength: number;
  confidence: "low" | "medium" | "high" | "very_high";
  timestamp: number;
}

let historicalWinRate = 0.52;

export function updateWinRate(won: boolean): void {
  const alpha = 0.05;
  historicalWinRate = historicalWinRate * (1 - alpha) + (won ? 1 : 0) * alpha;
}

export function computeVolatilityAnalysis(): VolatilityAnalysis {
  const { returns } = getLogReturns();
  const candles = getCandles();
  const now = Date.now();

  if (returns.length < 5) {
    return {
      rollingVolatility: 0,
      garchVariance: 0,
      historicalVolatility: 0,
      volatilityPercentile: 0.5,
      regime: "normal",
      atr: 0,
      timestamp: now,
    };
  }

  // Binance EURUSDT trades 24/7; M1 bars → 365 × 24 × 60 = 525 600 bars/year
  const PERIODS_PER_YEAR = 365 * 24 * 60;
  const rollingVol = rollingStd(returns, 20) * Math.sqrt(PERIODS_PER_YEAR);
  const histVol = std(returns) * Math.sqrt(PERIODS_PER_YEAR);
  const garchVar = garchVariance(returns);

  const windowVols: number[] = [];
  const step = 10;
  for (let i = 20; i <= returns.length; i += step) {
    const slice = returns.slice(i - 20, i);
    windowVols.push(std(slice));
  }
  const volPercentile =
    windowVols.length > 0
      ? windowVols.filter((v) => v <= rollingStd(returns, 20)).length / windowVols.length
      : 0.5;

  let regime: "low" | "normal" | "high" | "extreme";
  if (volPercentile < 0.25) regime = "low";
  else if (volPercentile < 0.75) regime = "normal";
  else if (volPercentile < 0.9) regime = "high";
  else regime = "extreme";

  let atr = 0;
  if (candles.length >= 2) {
    const period = Math.min(14, candles.length - 1);
    const trueRanges: number[] = [];
    for (let i = 1; i <= period; i++) {
      const c = candles[candles.length - i];
      const prev = candles[candles.length - i - 1];
      if (c && prev) {
        const tr = Math.max(
          c.high - c.low,
          Math.abs(c.high - prev.close),
          Math.abs(c.low - prev.close)
        );
        trueRanges.push(tr);
      }
    }
    if (trueRanges.length > 0) {
      atr = (trueRanges.reduce((a, b) => a + b, 0) / trueRanges.length) / 0.0001;
    }
  }

  return {
    rollingVolatility: rollingVol,
    garchVariance: garchVar,
    historicalVolatility: histVol,
    volatilityPercentile: volPercentile,
    regime,
    atr,
    timestamp: now,
  };
}

export function computeRegime(): RegimeClassification {
  const { returns } = getLogReturns();
  const hurst = computeHurst(returns);
  const vol = computeVolatilityAnalysis();
  const now = Date.now();

  const hurstContrib = hurst.regimeStrength;
  const volContrib = vol.volatilityPercentile;

  let regime: "trending" | "mean_reverting" | "volatile" | "stable";
  let description: string;
  let tradingImplication: "trend_follow" | "range_trade" | "reduce_size" | "wait";

  if (vol.regime === "extreme") {
    regime = "volatile";
    description = "Extreme volatility regime — high uncertainty, wide spreads expected";
    tradingImplication = "reduce_size";
  } else if (hurst.regime === "trending" && vol.regime !== "high") {
    regime = "trending";
    description = `Strong trending regime (H=${hurst.hurstExponent.toFixed(3)}) — momentum strategies favorable`;
    tradingImplication = "trend_follow";
  } else if (hurst.regime === "mean_reverting") {
    regime = "mean_reverting";
    description = `Mean-reverting regime (H=${hurst.hurstExponent.toFixed(3)}) — range-bound behavior expected`;
    tradingImplication = "range_trade";
  } else if (vol.regime === "high") {
    regime = "volatile";
    description = "High volatility with unclear direction — reduce position size";
    tradingImplication = "reduce_size";
  } else {
    regime = "stable";
    description = "Random walk / stable regime — low edge for directional signals";
    tradingImplication = "wait";
  }

  const confidence = (hurst.confidence + (returns.length > 50 ? 0.8 : 0.3)) / 2;

  return {
    regime,
    confidence: Math.min(1, confidence),
    hurstContribution: hurstContrib,
    volatilityContribution: volContrib,
    description,
    tradingImplication,
    timestamp: now,
  };
}

export function computeFeatureVector(): FeatureVector {
  const { returns } = getLogReturns();
  const now = Date.now();

  if (returns.length < 15) {
    return {
      momentum5: 0,
      momentum10: 0,
      rsi14: 50,
      volatility10: 0,
      drawdown: 0,
      returnMean: 0,
      returnStd: 0,
      zScore: 0,
      timestamp: now,
    };
  }

  const mom5 = returns.slice(-5).reduce((a, b) => a + b, 0);
  const mom10 = returns.slice(-10).reduce((a, b) => a + b, 0);
  const rsi14Val = rsi(returns, 14);
  const vol10 = rollingStd(returns, 10);
  const prices = returns.reduce(
    (acc, r) => {
      acc.push(acc[acc.length - 1] * Math.exp(r));
      return acc;
    },
    [1.0]
  );
  const dd = currentDrawdown(prices);
  const retMean = mean(returns.slice(-20));
  const retStd = std(returns.slice(-20));
  const lastReturn = returns[returns.length - 1];
  const zScore = retStd > 0 ? (lastReturn - retMean) / retStd : 0;

  return {
    momentum5: mom5,
    momentum10: mom10,
    rsi14: rsi14Val,
    volatility10: vol10,
    drawdown: dd,
    returnMean: retMean,
    returnStd: retStd,
    zScore,
    timestamp: now,
  };
}

export function computeBayesian(signalStrength: number): BayesianResult {
  const prior = historicalWinRate;
  const likelihood = 0.3 + 0.7 * signalStrength;
  const priorOdds = prior / (1 - prior);
  const likelihoodRatio = likelihood / (1 - likelihood + 0.001);
  const posteriorOdds = priorOdds * likelihoodRatio;
  const posterior = posteriorOdds / (1 + posteriorOdds);

  let confidence: "low" | "medium" | "high" | "very_high";
  if (posterior > 0.7) confidence = "very_high";
  else if (posterior > 0.6) confidence = "high";
  else if (posterior > 0.5) confidence = "medium";
  else confidence = "low";

  return {
    prior,
    likelihood,
    posterior: Math.min(1, Math.max(0, posterior)),
    signalStrength,
    confidence,
    timestamp: Date.now(),
  };
}
