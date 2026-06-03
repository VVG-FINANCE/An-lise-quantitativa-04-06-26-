import {
  getM1Candles,
  getM5Candles,
  getM15Candles,
  getH1Candles,
  getLatestPriceData,
  getWarmStartFactor,
  getSystemStatus,
  candlesToLogReturns,
} from "./timeframeEngine";
import { computeHurst } from "./hurst";
import { runMonteCarlo } from "./montecarlo";
import { mean, std, rsi, rollingStd } from "./statistics";
import { logger } from "./logger";
import { addToSignalHistory } from "./signalGenerator";
import type { OhlcCandle } from "./timeframeEngine";

// Expiry per profile — reflects how long each signal horizon stays relevant
const EXPIRY: Record<string, number> = {
  scalper:  15 * 60 * 1000,  // 15 min  (M1 short-term)
  day:      60 * 60 * 1000,  // 1 hour  (M1 intraday)
  swing:     4 * 60 * 60 * 1000,  // 4 hours (M5 multi-session)
  position: 12 * 60 * 60 * 1000,  // 12 hours (H1 macro)
};

export interface TimeframeSignal {
  timeframe: "scalper" | "day" | "swing" | "position";
  direction: "long" | "short" | "neutral";
  entry: number;
  takeProfit: number;
  stopLoss: number;
  tpPips: number;
  slPips: number;
  riskRewardRatio: number;
  score: number;
  confidence: number;
  regime: string;
  hurstExponent: number;
  isActive: boolean;
  requiredBars: number;
  availableBars: number;
  warmStartFactor: number;
  timestamp: number;
}

export interface MultiSignalResult {
  scalper: TimeframeSignal;
  day: TimeframeSignal;
  swing: TimeframeSignal;
  position: TimeframeSignal;
  h1Trend: "bullish" | "bearish" | "neutral";
  systemReady: boolean;
  warmStartFactor: number;
  timestamp: number;
}

const PIP = 0.0001;

function computeEma(prices: number[], period: number): number {
  if (prices.length === 0) return 0;
  const k = 2 / (period + 1);
  let ema = prices[0];
  for (let i = 1; i < prices.length; i++) {
    ema = prices[i] * k + ema * (1 - k);
  }
  return ema;
}

function detectH1Trend(h1Candles: OhlcCandle[]): "bullish" | "bearish" | "neutral" {
  if (h1Candles.length < 10) return "neutral";
  const closes = h1Candles.map((c) => c.close);
  const ema20 = computeEma(closes, Math.min(20, closes.length));
  const lastClose = closes[closes.length - 1];
  const diff = (lastClose - ema20) / ema20;
  if (diff > 0.0003) return "bullish";
  if (diff < -0.0003) return "bearish";
  return "neutral";
}

function computeAtr(candles: OhlcCandle[], period = 14): number {
  if (candles.length < 2) return 5;
  const n = Math.min(period, candles.length - 1);
  let atrSum = 0;
  for (let i = candles.length - n; i < candles.length; i++) {
    const c = candles[i];
    const prev = candles[i - 1];
    if (!prev) continue;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - prev.close), Math.abs(c.low - prev.close));
    atrSum += tr;
  }
  return (atrSum / n) / PIP;
}

function buildSignal(
  timeframe: TimeframeSignal["timeframe"],
  candles: OhlcCandle[],
  requiredBars: number,
  h1Trend: "bullish" | "bearish" | "neutral",
  warmStartFactor: number,
  tpMultiplier: number,
  slMultiplier: number
): TimeframeSignal {
  const now = Date.now();
  const status = getSystemStatus();
  const priceData = getLatestPriceData();
  const availableBars = candles.length;
  const isActive = availableBars >= requiredBars;

  if (!isActive || !priceData) {
    return {
      timeframe,
      direction: "neutral",
      entry: priceData?.price ?? 0,
      takeProfit: 0,
      stopLoss: 0,
      tpPips: 0,
      slPips: 0,
      riskRewardRatio: 0,
      score: 0,
      confidence: 0,
      regime: "inactive",
      hurstExponent: 0.5,
      isActive: false,
      requiredBars,
      availableBars,
      warmStartFactor,
      timestamp: now,
    };
  }

  const returns = candlesToLogReturns(candles);
  if (returns.length < 10) {
    return {
      timeframe,
      direction: "neutral",
      entry: priceData.price,
      takeProfit: priceData.price + 10 * PIP,
      stopLoss: priceData.price - 8 * PIP,
      tpPips: 10,
      slPips: 8,
      riskRewardRatio: 1.25,
      score: 0,
      confidence: 0,
      regime: "accumulating",
      hurstExponent: 0.5,
      isActive: true,
      requiredBars,
      availableBars,
      warmStartFactor,
      timestamp: now,
    };
  }

  const hurst = computeHurst(returns);
  const atrPips = computeAtr(candles);
  const tpPips = Math.min(50, Math.max(5, atrPips * tpMultiplier));
  const slPips = Math.min(35, Math.max(3, atrPips * slMultiplier));

  const mcResult = runMonteCarlo(returns, priceData.price, {
    tpPips,
    slPips,
    horizon: Math.min(20, Math.floor(availableBars / 5)),
    paths: 300,
  });

  const rsi14 = rsi(returns, 14);
  const mom5 = returns.slice(-5).reduce((a, b) => a + b, 0);
  const mom10 = returns.slice(-10).reduce((a, b) => a + b, 0);
  const vol10 = rollingStd(returns, 10);
  const retMean = mean(returns.slice(-20));
  const retStd = std(returns.slice(-20));
  const lastReturn = returns[returns.length - 1];
  const zScore = retStd > 0 ? (lastReturn - retMean) / retStd : 0;

  const mcProb = mcResult.probTakeProfit;
  const momentum = mom5 + mom10;
  const hurstBias = hurst.regime === "trending" ? Math.sign(momentum) : 0;
  const volPenalty = vol10 > 0.005 ? 0.5 : 1.0;

  let baseScore =
    0.3 * mcProb +
    0.25 * Math.min(1, Math.abs(momentum) / 0.002) +
    0.25 * hurst.regimeStrength +
    0.2 * Math.min(1, Math.abs(zScore) / 2);

  let direction: "long" | "short" | "neutral";

  if (hurst.regime === "trending") {
    if (hurstBias > 0 && rsi14 < 70) direction = "long";
    else if (hurstBias < 0 && rsi14 > 30) direction = "short";
    else direction = "neutral";
  } else if (hurst.regime === "mean_reverting") {
    if (rsi14 < 30) direction = "long";
    else if (rsi14 > 70) direction = "short";
    else direction = "neutral";
  } else {
    if (momentum > 0 && zScore > 0.5 && rsi14 < 65) direction = "long";
    else if (momentum < 0 && zScore < -0.5 && rsi14 > 35) direction = "short";
    else direction = "neutral";
  }

  if (h1Trend === "bearish" && direction === "long") direction = "neutral";
  if (h1Trend === "bullish" && direction === "short") direction = "neutral";

  if (direction === "neutral") baseScore *= 0.3;

  const confidence = Math.min(1, baseScore * volPenalty * warmStartFactor);
  const score = Math.round(confidence * 100);

  const entry = direction === "long" ? priceData.ask : direction === "short" ? priceData.bid : priceData.price;
  const takeProfit =
    direction === "long" ? entry + tpPips * PIP :
    direction === "short" ? entry - tpPips * PIP :
    entry + tpPips * PIP;
  const stopLoss =
    direction === "long" ? entry - slPips * PIP :
    direction === "short" ? entry + slPips * PIP :
    entry - slPips * PIP;

  const regime = (() => {
    if (hurst.regime === "trending") return "trending";
    if (hurst.regime === "mean_reverting") return "mean_reverting";
    return "stable";
  })();

  return {
    timeframe,
    direction,
    entry,
    takeProfit,
    stopLoss,
    tpPips,
    slPips,
    riskRewardRatio: parseFloat((tpPips / slPips).toFixed(2)),
    score,
    confidence,
    regime,
    hurstExponent: hurst.hurstExponent,
    isActive: true,
    requiredBars,
    availableBars,
    warmStartFactor,
    timestamp: now,
  };
}

export function generateMultiSignal(): MultiSignalResult {
  const now = Date.now();
  const warmStartFactor = getWarmStartFactor();
  const status = getSystemStatus();

  const m1 = getM1Candles();
  const m5 = getM5Candles();
  const h1 = getH1Candles();

  const h1Trend = detectH1Trend(h1);

  const scalper = buildSignal("scalper", m1.slice(-60), 50, h1Trend, warmStartFactor, 1.5, 1.0);
  const day = buildSignal("day", m1.slice(-150), 100, h1Trend, warmStartFactor, 2.0, 1.2);
  const swing = buildSignal("swing", m5.slice(-80), 50, h1Trend, warmStartFactor, 3.0, 1.8);
  const position = buildSignal("position", h1.slice(-40), 20, h1Trend, warmStartFactor, 5.0, 3.0);

  // Record non-neutral, active signals to shared history with per-profile expiry
  for (const sig of [scalper, day, swing, position]) {
    if (sig.isActive && sig.direction !== "neutral") {
      addToSignalHistory({
        direction: sig.direction,
        score: sig.score,
        entry1: sig.entry,
        takeProfit: sig.takeProfit,
        stopLoss: sig.stopLoss,
        regime: sig.regime,
        timestamp: now,
        expiresAt: now + (EXPIRY[sig.timeframe] ?? 30 * 60 * 1000),
        timeframe: sig.timeframe,
      });
    }
  }

  const systemReady = status.bootstrapped && warmStartFactor >= 0.8;

  logger.info(
    {
      h1Trend,
      warmStartFactor: warmStartFactor.toFixed(2),
      scalper: { dir: scalper.direction, score: scalper.score, active: scalper.isActive },
      day: { dir: day.direction, score: day.score, active: day.isActive },
      swing: { dir: swing.direction, score: swing.score, active: swing.isActive },
      position: { dir: position.direction, score: position.score, active: position.isActive },
    },
    "Multi-horizon signals generated"
  );

  return {
    scalper,
    day,
    swing,
    position,
    h1Trend,
    systemReady,
    warmStartFactor,
    timestamp: now,
  };
}
