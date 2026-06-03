import { getLogReturns, getCandles } from "./priceBuffer";
import {
  getM5Candles,
  getM15Candles,
  getH1Candles,
} from "./timeframeEngine";
import { computeHurst } from "./hurst";
import { rollingStd, percentile } from "./statistics";

export type AdaptiveRegimeType =
  | "TRENDING_EXPANSION"
  | "TRENDING_COMPRESSION"
  | "RANGE_EXPANSION"
  | "RANGE_COMPRESSION"
  | "REVERSAL_ZONE";

export interface AdaptiveRegimeResult {
  regime: AdaptiveRegimeType;
  confidence: number;
  hurstExponent: number;
  volatilityPercentile: number;
  adxProxy: number;
  bbWidthPercentile: number;
  description: string;
  tradingBias: "trend_follow" | "range_trade" | "reversal" | "avoid";
  suggestedTpMultiplier: number;
  suggestedSlMultiplier: number;
  timestamp: number;
}

function computeADXProxy(candles: { high: number; low: number; close: number }[]): number {
  if (candles.length < 14) return 0.25;
  const period = Math.min(14, candles.length - 1);
  let dmPlus = 0;
  let dmMinus = 0;
  let tr = 0;
  for (let i = 1; i <= period; i++) {
    const curr = candles[candles.length - i];
    const prev = candles[candles.length - i - 1];
    if (!curr || !prev) continue;
    const upMove = curr.high - prev.high;
    const downMove = prev.low - curr.low;
    dmPlus += upMove > downMove && upMove > 0 ? upMove : 0;
    dmMinus += downMove > upMove && downMove > 0 ? downMove : 0;
    const trRange = Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prev.close),
      Math.abs(curr.low - prev.close)
    );
    tr += trRange;
  }
  if (tr === 0) return 0.25;
  const diPlus = (dmPlus / tr) * 100;
  const diMinus = (dmMinus / tr) * 100;
  const diSum = diPlus + diMinus;
  if (diSum === 0) return 0;
  const dx = (Math.abs(diPlus - diMinus) / diSum) * 100;
  return Math.min(1, dx / 100);
}

function computeBBWidthPercentile(returns: number[], window = 20): number {
  if (returns.length < window * 2) return 0.5;
  const bandWidths: number[] = [];
  const step = 5;
  for (let i = window; i <= returns.length; i += step) {
    const slice = returns.slice(i - window, i);
    const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
    const variance = slice.reduce((a, b) => a + (b - mean) ** 2, 0) / slice.length;
    bandWidths.push(Math.sqrt(variance) * 2);
  }
  if (bandWidths.length === 0) return 0.5;
  const currentWidth = rollingStd(returns, window) * 2;
  const below = bandWidths.filter((w) => w <= currentWidth).length;
  return below / bandWidths.length;
}

export function computeAdaptiveRegime(): AdaptiveRegimeResult {
  const { returns } = getLogReturns();
  const m15Candles = getM15Candles();
  const h1Candles = getH1Candles();
  const now = Date.now();

  if (returns.length < 30) {
    return {
      regime: "RANGE_COMPRESSION",
      confidence: 0.3,
      hurstExponent: 0.5,
      volatilityPercentile: 0.5,
      adxProxy: 0.25,
      bbWidthPercentile: 0.5,
      description: "Insufficient data — accumulating candles",
      tradingBias: "avoid",
      suggestedTpMultiplier: 1.0,
      suggestedSlMultiplier: 1.0,
      timestamp: now,
    };
  }

  const hurst = computeHurst(returns);
  const H = hurst.hurstExponent;

  const allVols: number[] = [];
  const step = 10;
  for (let i = 20; i <= returns.length; i += step) {
    allVols.push(rollingStd(returns.slice(0, i), 20));
  }
  const currentVol = rollingStd(returns, 20);
  const volPct =
    allVols.length > 0
      ? allVols.filter((v) => v <= currentVol).length / allVols.length
      : 0.5;

  const candleSource = m15Candles.length >= 14 ? m15Candles : h1Candles;
  const adxProxy = computeADXProxy(candleSource);
  const bbWidthPct = computeBBWidthPercentile(returns);

  let regime: AdaptiveRegimeType;
  let tradingBias: "trend_follow" | "range_trade" | "reversal" | "avoid";
  let suggestedTpMultiplier = 1.0;
  let suggestedSlMultiplier = 1.0;
  let description: string;

  const isTrending = H > 0.60;
  const isMeanRev = H < 0.45;
  const highVol = volPct > 0.7;
  const lowVol = volPct < 0.3;
  const strongADX = adxProxy > 0.5;
  const expandingBB = bbWidthPct > 0.6;
  const contractingBB = bbWidthPct < 0.4;

  if (isTrending && strongADX && expandingBB) {
    regime = "TRENDING_EXPANSION";
    tradingBias = "trend_follow";
    suggestedTpMultiplier = 1.8;
    suggestedSlMultiplier = 1.0;
    description = `Strong trend with expanding volatility (H=${H.toFixed(3)}, ADX=${(adxProxy * 100).toFixed(0)}) — ride momentum`;
  } else if (isTrending && (contractingBB || !strongADX)) {
    regime = "TRENDING_COMPRESSION";
    tradingBias = "trend_follow";
    suggestedTpMultiplier = 1.2;
    suggestedSlMultiplier = 0.9;
    description = `Trend consolidating with compression (H=${H.toFixed(3)}) — enter on breakout`;
  } else if (isMeanRev && expandingBB) {
    regime = "RANGE_EXPANSION";
    tradingBias = "range_trade";
    suggestedTpMultiplier = 1.0;
    suggestedSlMultiplier = 1.1;
    description = `Mean-reverting with volatility spike (H=${H.toFixed(3)}) — fade extremes`;
  } else if (isMeanRev && contractingBB) {
    regime = "RANGE_COMPRESSION";
    tradingBias = "range_trade";
    suggestedTpMultiplier = 0.8;
    suggestedSlMultiplier = 0.8;
    description = `Tight range with low volatility (H=${H.toFixed(3)}) — wait for breakout`;
  } else if (highVol && !isTrending) {
    regime = "REVERSAL_ZONE";
    tradingBias = "reversal";
    suggestedTpMultiplier = 0.9;
    suggestedSlMultiplier = 1.3;
    description = `High volatility with uncertain direction — potential reversal zone`;
  } else {
    regime = "RANGE_COMPRESSION";
    tradingBias = "avoid";
    suggestedTpMultiplier = 1.0;
    suggestedSlMultiplier = 1.0;
    description = `Neutral / random walk regime — low directional edge`;
  }

  const hurstConf = Math.min(1, Math.abs(H - 0.5) * 4);
  const dataConf = Math.min(1, returns.length / 200);
  const confidence = (hurstConf * 0.5 + adxProxy * 0.3 + dataConf * 0.2);

  return {
    regime,
    confidence: Math.min(0.95, confidence),
    hurstExponent: H,
    volatilityPercentile: volPct,
    adxProxy,
    bbWidthPercentile: bbWidthPct,
    description,
    tradingBias,
    suggestedTpMultiplier,
    suggestedSlMultiplier,
    timestamp: now,
  };
}
