import { getLogReturns, getCandles } from "./priceBuffer";
import { runMonteCarlo } from "./montecarlo";
import { computeExpectancy } from "./expectancyEngine";
import { signalHistory } from "./signalGenerator";

export interface SimulationResult {
  tpPips: number;
  slPips: number;
  horizon: number;
  probTakeProfit: number;
  probStopLoss: number;
  expectedReturn: number;
  adjustedExpectancy: number;
  riskRewardRatio: number;
  kellyFraction: number;
  recommendation: string;
  timestamp: number;
}

export function simulateDecision(
  tpPips = 15,
  slPips = 10,
  horizon = 20
): SimulationResult {
  const now = Date.now();
  const { returns } = getLogReturns();
  const candles = getCandles();

  const tp = Math.max(1, tpPips);
  const sl = Math.max(1, slPips);
  const h = Math.max(1, Math.min(200, horizon));
  const rr = tp / sl;

  if (returns.length < 20 || candles.length === 0) {
    return {
      tpPips: tp,
      slPips: sl,
      horizon: h,
      probTakeProfit: 0.5,
      probStopLoss: 0.5,
      expectedReturn: 0,
      adjustedExpectancy: 0,
      riskRewardRatio: rr,
      kellyFraction: 0,
      recommendation: "Insufficient data for simulation",
      timestamp: now,
    };
  }

  const price = candles[candles.length - 1].close;
  const mc = runMonteCarlo(returns, price, { tpPips: tp, slPips: sl, horizon: h, paths: 1000 });
  const histExp = computeExpectancy();

  const mcWR = mc.probTakeProfit;
  const winRate = histExp.totalTrades > 5
    ? histExp.winRate * 0.6 + mcWR * 0.4
    : mcWR;

  const adjustedExpectancy = winRate * tp - (1 - winRate) * sl;
  const kellyFraction = sl > 0
    ? Math.max(0, winRate - (1 - winRate) / rr)
    : 0;

  let recommendation = "";
  if (adjustedExpectancy < 0) {
    recommendation = `Negative expectancy (${adjustedExpectancy.toFixed(2)} pips) — adjust TP/SL ratio or avoid`;
  } else if (rr < 1.0) {
    recommendation = `RR=${rr.toFixed(2)} below 1:1 — increase TP or reduce SL`;
  } else if (rr >= 2.0 && adjustedExpectancy > 0) {
    recommendation = `Excellent setup: RR=${rr.toFixed(2)}, E=${adjustedExpectancy.toFixed(2)} pips, Kelly=${(kellyFraction * 100).toFixed(1)}%`;
  } else {
    recommendation = `Acceptable: RR=${rr.toFixed(2)}, E=${adjustedExpectancy.toFixed(2)} pips, consider ${rr < 1.5 ? "wider TP" : "current params"}`;
  }

  return {
    tpPips: tp,
    slPips: sl,
    horizon: h,
    probTakeProfit: mc.probTakeProfit,
    probStopLoss: mc.probStopLoss,
    expectedReturn: mc.expectedReturn,
    adjustedExpectancy,
    riskRewardRatio: rr,
    kellyFraction: Math.min(0.5, kellyFraction),
    recommendation,
    timestamp: now,
  };
}
