import { getLogReturns, getCandles } from "./priceBuffer";
import { rsi, rollingStd } from "./statistics";

export type TrapType = "bull_trap" | "bear_trap" | "fake_breakout" | "liquidity_grab" | "none";
export type WarningLevel = "none" | "low" | "medium" | "high";

export interface TrapDetectionResult {
  trapDetected: boolean;
  trapType: TrapType;
  trapProbability: number;
  rsiDivergence: boolean;
  priceVelocityAnomaly: boolean;
  description: string;
  warningLevel: WarningLevel;
  timestamp: number;
}

export function detectTrap(): TrapDetectionResult {
  const { returns } = getLogReturns();
  const candles = getCandles();
  const now = Date.now();

  if (returns.length < 30 || candles.length < 20) {
    return {
      trapDetected: false,
      trapType: "none",
      trapProbability: 0,
      rsiDivergence: false,
      priceVelocityAnomaly: false,
      description: "Insufficient data for trap detection",
      warningLevel: "none",
      timestamp: now,
    };
  }

  const rsiCurrent = rsi(returns, 14);
  const rsiPrev = rsi(returns.slice(0, -5), 14);

  const lastCandles = candles.slice(-20);
  const recentHighs = lastCandles.map((c) => c.high);
  const recentLows = lastCandles.map((c) => c.low);
  const currentPrice = candles[candles.length - 1].close;
  const prevHigh = Math.max(...recentHighs.slice(0, -3));
  const prevLow = Math.min(...recentLows.slice(0, -3));
  const latestHigh = Math.max(...recentHighs.slice(-3));
  const latestLow = Math.min(...recentLows.slice(-3));
  const mom5 = returns.slice(-5).reduce((a, b) => a + b, 0);
  const vol = rollingStd(returns, 10);
  const velocityNorm = Math.abs(mom5) / (vol + 1e-9);
  const priceVelocityAnomaly = velocityNorm > 4.0;

  let trapType: TrapType = "none";
  let trapProbability = 0;
  let rsiDivergence = false;
  let description = "No trap detected";

  // Bull trap: price broke above recent high but RSI diverges (lower high)
  const brokeHigh = latestHigh > prevHigh * 1.0002;
  const rsiLowerHigh = rsiCurrent < rsiPrev;
  if (brokeHigh && rsiLowerHigh && mom5 < 0) {
    trapType = "bull_trap";
    rsiDivergence = true;
    trapProbability = 0.6 + Math.min(0.3, (rsiPrev - rsiCurrent) / 20);
    description = `Bull trap: price broke high (${latestHigh.toFixed(5)}) but RSI diverging (${rsiCurrent.toFixed(1)} < ${rsiPrev.toFixed(1)}) and momentum reversing`;
  }

  // Bear trap: price broke below recent low but RSI diverges (higher low)
  const brokeLow = latestLow < prevLow * 0.9998;
  const rsiHigherLow = rsiCurrent > rsiPrev;
  if (brokeLow && rsiHigherLow && mom5 > 0 && trapType === "none") {
    trapType = "bear_trap";
    rsiDivergence = true;
    trapProbability = 0.6 + Math.min(0.3, (rsiCurrent - rsiPrev) / 20);
    description = `Bear trap: price broke low (${latestLow.toFixed(5)}) but RSI diverging (${rsiCurrent.toFixed(1)} > ${rsiPrev.toFixed(1)}) and momentum reversing`;
  }

  // Liquidity grab: extreme velocity spike followed by reversal
  if (trapType === "none" && priceVelocityAnomaly) {
    const prevMom = returns.slice(-10, -5).reduce((a, b) => a + b, 0);
    const directionFlip = Math.sign(mom5) !== Math.sign(prevMom);
    if (directionFlip) {
      trapType = "liquidity_grab";
      trapProbability = 0.5;
      description = `Liquidity grab: velocity ${velocityNorm.toFixed(1)}σ with direction flip`;
    }
  }

  // Fake breakout: extended wick relative to body
  if (trapType === "none" && candles.length >= 3) {
    const lastC = candles[candles.length - 1];
    const body = Math.abs(lastC.close - lastC.open);
    const totalRange = lastC.high - lastC.low;
    const wickRatio = totalRange > 0 ? (totalRange - body) / totalRange : 0;
    if (wickRatio > 0.75) {
      trapType = "fake_breakout";
      trapProbability = 0.4 + wickRatio * 0.2;
      description = `Fake breakout: wick ratio ${(wickRatio * 100).toFixed(0)}% — high rejection`;
    }
  }

  const trapDetected = trapProbability > 0.4;
  const warningLevel: WarningLevel =
    trapProbability > 0.7 ? "high"
    : trapProbability > 0.5 ? "medium"
    : trapProbability > 0.3 ? "low"
    : "none";

  return {
    trapDetected,
    trapType,
    trapProbability,
    rsiDivergence,
    priceVelocityAnomaly,
    description,
    warningLevel,
    timestamp: now,
  };
}
