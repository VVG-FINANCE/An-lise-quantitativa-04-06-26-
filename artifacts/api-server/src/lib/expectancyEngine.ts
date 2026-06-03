import { signalHistory } from "./signalGenerator";

export interface ExpectancyResult {
  expectancy: number;
  winRate: number;
  avgWinPips: number;
  avgLossPips: number;
  totalTrades: number;
  projectedMonthlyReturn: number;
  kellyFraction: number;
  timestamp: number;
}

const PIP = 0.0001;

export function computeExpectancy(): ExpectancyResult {
  const now = Date.now();
  const resolved = signalHistory.filter(
    (s) => s.outcome === "tp_hit" || s.outcome === "sl_hit"
  );
  const totalTrades = resolved.length;

  if (totalTrades < 3) {
    // Return zeros — winRate: 0.5 was a fabricated default not derived from any trade data
    return {
      expectancy: 0,
      winRate: 0,
      avgWinPips: 0,
      avgLossPips: 0,
      totalTrades,
      projectedMonthlyReturn: 0,
      kellyFraction: 0,
      timestamp: now,
    };
  }

  const tpHits = resolved.filter((s) => s.outcome === "tp_hit");
  const slHits = resolved.filter((s) => s.outcome === "sl_hit");
  const winRate = tpHits.length / totalTrades;

  // 0 when no data — avoids fabricated defaults (previously: 15 for wins, 10 for losses)
  const avgWinPips =
    tpHits.length > 0
      ? tpHits.reduce((sum, s) => {
          const pips =
            s.direction === "long"
              ? (s.takeProfit - s.entry1) / PIP
              : (s.entry1 - s.takeProfit) / PIP;
          return sum + Math.abs(pips);
        }, 0) / tpHits.length
      : 0;

  const avgLossPips =
    slHits.length > 0
      ? slHits.reduce((sum, s) => {
          const pips =
            s.direction === "long"
              ? (s.entry1 - s.stopLoss) / PIP
              : (s.stopLoss - s.entry1) / PIP;
          return sum + Math.abs(pips);
        }, 0) / slHits.length
      : 0;

  const expectancy = winRate * avgWinPips - (1 - winRate) * avgLossPips;
  const MONTHLY_TRADES = 20;
  const projectedMonthlyReturn = expectancy * MONTHLY_TRADES;

  const kellyFraction =
    avgWinPips > 0 && avgLossPips > 0
      ? Math.max(0, winRate - (1 - winRate) / (avgWinPips / avgLossPips))
      : 0;

  return {
    expectancy,
    winRate,
    avgWinPips,
    avgLossPips,
    totalTrades,
    projectedMonthlyReturn,
    kellyFraction: Math.min(0.5, kellyFraction),
    timestamp: now,
  };
}
