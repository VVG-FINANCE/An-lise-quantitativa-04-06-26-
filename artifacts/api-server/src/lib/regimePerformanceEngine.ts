import { signalHistory } from "./signalGenerator";
import { computeAdaptiveRegime } from "./marketRegimeEngine";

export interface RegimePerformanceStat {
  regime: string;
  totalSignals: number;
  winRate: number;
  avgReturn: number;
  avgScore: number;
  tpHits: number;
  slHits: number;
  bestExpert: string;
}

export interface RegimePerformanceList {
  regimes: RegimePerformanceStat[];
  currentRegime: string;
  bestRegime: string;
  timestamp: number;
}

const ALL_REGIMES = [
  "TRENDING_EXPANSION",
  "TRENDING_COMPRESSION",
  "RANGE_EXPANSION",
  "RANGE_COMPRESSION",
  "REVERSAL_ZONE",
];

const BEST_EXPERTS_PER_REGIME: Record<string, string> = {
  TRENDING_EXPANSION: "Momentum Expert",
  TRENDING_COMPRESSION: "Hurst Expert",
  RANGE_EXPANSION: "RSI Expert",
  RANGE_COMPRESSION: "RSI Expert",
  REVERSAL_ZONE: "Structure Expert",
};

export function computeRegimePerformance(): RegimePerformanceList {
  const now = Date.now();
  const adaptiveRegime = computeAdaptiveRegime();
  const currentRegime = adaptiveRegime.regime;
  const PIP = 0.0001;

  const regimes: RegimePerformanceStat[] = ALL_REGIMES.map((regime) => {
    const group = signalHistory.filter((s) => s.regime === regime);
    const resolved = group.filter((s) => s.outcome === "tp_hit" || s.outcome === "sl_hit");
    const tpHits = resolved.filter((s) => s.outcome === "tp_hit").length;
    const slHits = resolved.filter((s) => s.outcome === "sl_hit").length;
    const winRate = resolved.length > 0 ? tpHits / resolved.length : 0;
    const avgScore = group.length > 0
      ? group.reduce((a, s) => a + s.score, 0) / group.length
      : 0;

    let avgReturn = 0;
    if (resolved.length > 0) {
      avgReturn =
        resolved.reduce((sum, s) => {
          if (s.outcome === "tp_hit") {
            return sum + Math.abs(s.takeProfit - s.entry1) / PIP;
          } else {
            return sum - Math.abs(s.entry1 - s.stopLoss) / PIP;
          }
        }, 0) / resolved.length;
    }

    return {
      regime,
      totalSignals: group.length,
      winRate,
      avgReturn,
      avgScore,
      tpHits,
      slHits,
      bestExpert: BEST_EXPERTS_PER_REGIME[regime] ?? "Momentum Expert",
    };
  });

  const withData = regimes.filter((r) => r.totalSignals > 0);
  const bestRegime = withData.length > 0
    ? withData.sort((a, b) => b.winRate - a.winRate)[0].regime
    : currentRegime;

  return {
    regimes,
    currentRegime,
    bestRegime,
    timestamp: now,
  };
}
