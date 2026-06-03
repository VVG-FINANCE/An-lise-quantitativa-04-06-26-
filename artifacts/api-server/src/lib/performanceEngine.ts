import { signalHistory } from "./signalGenerator";
import { computeQuantMetrics } from "./quantitativeMetrics";
import { computeAdaptiveRegime } from "./marketRegimeEngine";
import { computeExpectancy } from "./expectancyEngine";

export interface PerformanceMetrics {
  totalSignals: number;
  resolvedSignals: number;
  winRate: number;
  avgScore: number;
  avgRR: number;
  sharpeRatio: number;
  sortinoRatio: number;
  maxDrawdown: number;
  profitFactor: number;
  expectancy: number;
  byTimeframe: Record<string, { total: number; winRate: number; avgScore: number }>;
  byDirection: {
    long: { total: number; winRate: number };
    short: { total: number; winRate: number };
  };
  timestamp: number;
}

export function computePerformanceMetrics(): PerformanceMetrics {
  const now = Date.now();
  const qm = computeQuantMetrics();
  const exp = computeExpectancy();

  const resolved = signalHistory.filter((s) => s.outcome === "tp_hit" || s.outcome === "sl_hit");
  const totalSignals = signalHistory.length;
  const winRate = qm.winRate;
  const avgScore = totalSignals > 0
    ? signalHistory.reduce((a, s) => a + s.score, 0) / totalSignals
    : 0;

  const PIP = 0.0001;
  const avgRR = resolved.length > 0
    ? resolved.reduce((a, s) => {
        const tp = Math.abs(s.takeProfit - s.entry1) / PIP;
        const sl = Math.abs(s.entry1 - s.stopLoss) / PIP;
        return a + (sl > 0 ? tp / sl : 0);
      }, 0) / resolved.length
    : 1.5;

  const timeframes = Array.from(new Set(signalHistory.map((s) => s.timeframe)));
  const byTimeframe: Record<string, { total: number; winRate: number; avgScore: number }> = {};
  for (const tf of timeframes) {
    const group = signalHistory.filter((s) => s.timeframe === tf);
    const groupResolved = group.filter((s) => s.outcome === "tp_hit" || s.outcome === "sl_hit");
    const groupTP = groupResolved.filter((s) => s.outcome === "tp_hit");
    byTimeframe[tf] = {
      total: group.length,
      winRate: groupResolved.length > 0 ? groupTP.length / groupResolved.length : 0,
      avgScore: group.length > 0 ? group.reduce((a, s) => a + s.score, 0) / group.length : 0,
    };
  }

  const longSignals = signalHistory.filter((s) => s.direction === "long");
  const shortSignals = signalHistory.filter((s) => s.direction === "short");
  const longResolved = longSignals.filter((s) => s.outcome === "tp_hit" || s.outcome === "sl_hit");
  const shortResolved = shortSignals.filter((s) => s.outcome === "tp_hit" || s.outcome === "sl_hit");
  const longTP = longResolved.filter((s) => s.outcome === "tp_hit");
  const shortTP = shortResolved.filter((s) => s.outcome === "tp_hit");

  return {
    totalSignals,
    resolvedSignals: resolved.length,
    winRate,
    avgScore,
    avgRR,
    sharpeRatio: qm.sharpeRatio,
    sortinoRatio: qm.sortinoRatio,
    maxDrawdown: qm.maxDrawdown,
    profitFactor: qm.profitFactor,
    expectancy: exp.expectancy,
    byTimeframe,
    byDirection: {
      long: {
        total: longSignals.length,
        winRate: longResolved.length > 0 ? longTP.length / longResolved.length : 0,
      },
      short: {
        total: shortSignals.length,
        winRate: shortResolved.length > 0 ? shortTP.length / shortResolved.length : 0,
      },
    },
    timestamp: now,
  };
}
