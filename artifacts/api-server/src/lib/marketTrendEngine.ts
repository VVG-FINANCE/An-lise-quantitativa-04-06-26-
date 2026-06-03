// Phase 4: Market Trend Engine
// Classifies macro trend: STRONG_BULLISH / BULLISH / NEUTRAL / BEARISH / STRONG_BEARISH
// Based on multi-timeframe EMA crossover analysis with ADX-like momentum filter.

import { getCandles } from "./priceBuffer";
import { getM5Candles, getM15Candles, getH1Candles } from "./timeframeEngine";

export type MarketTrend =
  | "STRONG_BULLISH"
  | "BULLISH"
  | "NEUTRAL"
  | "BEARISH"
  | "STRONG_BEARISH";

export interface MarketTrendResult {
  trend: MarketTrend;
  trendScore: number;         // -100 to +100 (negative = bearish, positive = bullish)
  ema9: number;
  ema21: number;
  ema50: number;
  ema200: number;
  trendStrength: number;      // 0–1 how aligned the EMAs are
  priceAboveEMA200: boolean;
  momentum20: number;         // 20-bar price momentum in pips
  description: string;
  timestamp: number;
}

function ema(prices: number[], period: number): number {
  if (prices.length === 0) return 0;
  if (prices.length < period) return prices[prices.length - 1];
  const k = 2 / (period + 1);
  let emaVal = prices.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < prices.length; i++) {
    emaVal = prices[i] * k + emaVal * (1 - k);
  }
  return emaVal;
}

function emaArray(prices: number[], period: number): number[] {
  if (prices.length < period) return prices.map(() => prices[prices.length - 1]);
  const k = 2 / (period + 1);
  const result: number[] = new Array(prices.length).fill(0);
  result[period - 1] = prices.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < prices.length; i++) {
    result[i] = prices[i] * k + result[i - 1] * (1 - k);
  }
  // Fill leading values with first valid EMA
  for (let i = 0; i < period - 1; i++) result[i] = result[period - 1];
  return result;
}

export function computeMarketTrend(): MarketTrendResult {
  const now = Date.now();
  const m1 = getCandles();
  const m15 = getM15Candles();
  const h1 = getH1Candles();

  // Use M15 for trend analysis if available, else M1
  const candles = m15.length >= 200 ? m15 : m1;

  const defaultResult: MarketTrendResult = {
    trend: "NEUTRAL",
    trendScore: 0,
    ema9: 0,
    ema21: 0,
    ema50: 0,
    ema200: 0,
    trendStrength: 0,
    priceAboveEMA200: false,
    momentum20: 0,
    description: "Insufficient data for trend analysis",
    timestamp: now,
  };

  if (candles.length < 30) return defaultResult;

  const closes = candles.map((c) => c.close);
  const lastClose = closes[closes.length - 1];

  const e9 = ema(closes, Math.min(9, closes.length));
  const e21 = ema(closes, Math.min(21, closes.length));
  const e50 = ema(closes, Math.min(50, closes.length));
  const e200 = ema(closes, Math.min(200, closes.length));

  const PIP = 0.0001;

  // Score each EMA alignment
  let score = 0;

  // Price vs EMA9 (+/-20 pts)
  if (lastClose > e9) score += 20;
  else score -= 20;

  // Price vs EMA21 (+/-20 pts)
  if (lastClose > e21) score += 20;
  else score -= 20;

  // Price vs EMA50 (+/-25 pts)
  if (lastClose > e50) score += 25;
  else score -= 25;

  // Price vs EMA200 (+/-35 pts)
  if (lastClose > e200) score += 35;
  else score -= 35;

  // EMA stacking bonus: if all EMAs are aligned (EMA9 > EMA21 > EMA50 > EMA200 for bull)
  const bullStack = e9 > e21 && e21 > e50 && e50 > e200;
  const bearStack = e9 < e21 && e21 < e50 && e50 < e200;
  if (bullStack) score += 15;
  if (bearStack) score -= 15;

  // Clamp to -100..100
  score = Math.max(-100, Math.min(100, score));

  // Trend strength: how many of the 4 EMAs agree
  const aboveCount = [e9, e21, e50, e200].filter((e) => lastClose > e).length;
  const trendStrength = Math.abs(aboveCount / 4 - 0.5) * 2;

  // Momentum: 20-bar price change in pips
  const momentum20Candle = candles.length >= 20 ? candles[candles.length - 20] : candles[0];
  const momentum20Pips = (lastClose - momentum20Candle.close) / PIP;

  // Classification
  let trend: MarketTrend;
  if (score >= 60) {
    trend = "STRONG_BULLISH";
  } else if (score >= 20) {
    trend = "BULLISH";
  } else if (score <= -60) {
    trend = "STRONG_BEARISH";
  } else if (score <= -20) {
    trend = "BEARISH";
  } else {
    trend = "NEUTRAL";
  }

  const descriptions: Record<MarketTrend, string> = {
    STRONG_BULLISH: `Strong bullish trend — price above all EMAs, EMA stack aligned. Momentum +${momentum20Pips.toFixed(1)}p`,
    BULLISH: `Bullish bias — price above most EMAs. Momentum +${momentum20Pips.toFixed(1)}p`,
    NEUTRAL: `Neutral — mixed EMA signals. No clear directional bias`,
    BEARISH: `Bearish bias — price below most EMAs. Momentum ${momentum20Pips.toFixed(1)}p`,
    STRONG_BEARISH: `Strong bearish trend — price below all EMAs, EMA stack inverted. Momentum ${momentum20Pips.toFixed(1)}p`,
  };

  return {
    trend,
    trendScore: score,
    ema9: e9,
    ema21: e21,
    ema50: e50,
    ema200: e200,
    trendStrength,
    priceAboveEMA200: lastClose > e200,
    momentum20: momentum20Pips,
    description: descriptions[trend],
    timestamp: now,
  };
}
