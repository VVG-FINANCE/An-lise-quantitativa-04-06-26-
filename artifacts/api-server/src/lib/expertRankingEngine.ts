import { signalHistory } from "./signalGenerator";
import { computeAdaptiveRegime } from "./marketRegimeEngine";

export interface ExpertRanking {
  rank: number;
  expertId: string;
  expertName: string;
  accuracy: number;
  precision: number;
  totalVotes: number;
  correctVotes: number;
  currentWeight: number;
  bestRegime: string;
  worstRegime: string;
}

export interface ExpertRankingList {
  rankings: ExpertRanking[];
  topExpert: string;
  lastUpdated: number;
  timestamp: number;
}

const EXPERT_NAMES: Record<string, string> = {
  rsi: "RSI Expert",
  momentum: "Momentum Expert",
  hurst: "Hurst Expert",
  volatility: "Volatility Expert",
  montecarlo: "Monte Carlo Expert",
  structure: "Structure Expert",
  multitf: "Multi-TF Expert",
};

const REGIME_WEIGHTS_BY_REGIME: Record<string, Record<string, number>> = {
  TRENDING_EXPANSION: { rsi: 0.10, momentum: 0.25, hurst: 0.25, volatility: 0.10, montecarlo: 0.15, structure: 0.10, multitf: 0.05 },
  TRENDING_COMPRESSION: { rsi: 0.10, momentum: 0.20, hurst: 0.20, volatility: 0.15, montecarlo: 0.15, structure: 0.15, multitf: 0.05 },
  RANGE_EXPANSION: { rsi: 0.25, momentum: 0.10, hurst: 0.15, volatility: 0.20, montecarlo: 0.15, structure: 0.10, multitf: 0.05 },
  RANGE_COMPRESSION: { rsi: 0.25, momentum: 0.10, hurst: 0.15, volatility: 0.10, montecarlo: 0.20, structure: 0.15, multitf: 0.05 },
  REVERSAL_ZONE: { rsi: 0.20, momentum: 0.10, hurst: 0.10, volatility: 0.20, montecarlo: 0.15, structure: 0.20, multitf: 0.05 },
};

export function computeExpertRankings(): ExpertRankingList {
  const now = Date.now();
  const regime = computeAdaptiveRegime();
  const currentWeights = REGIME_WEIGHTS_BY_REGIME[regime.regime] ?? REGIME_WEIGHTS_BY_REGIME.RANGE_COMPRESSION;

  // Regime-affinity: derived from REGIME_WEIGHTS — higher weight = better fit
  const EXPERT_BEST_REGIME: Record<string, string> = {
    rsi:        "RANGE_COMPRESSION",
    momentum:   "TRENDING_EXPANSION",
    hurst:      "TRENDING_EXPANSION",
    volatility: "RANGE_EXPANSION",
    montecarlo: "RANGE_COMPRESSION",
    structure:  "REVERSAL_ZONE",
    multitf:    "TRENDING_EXPANSION",
  };
  const EXPERT_WORST_REGIME: Record<string, string> = {
    rsi:        "TRENDING_EXPANSION",
    momentum:   "REVERSAL_ZONE",
    hurst:      "REVERSAL_ZONE",
    volatility: "RANGE_COMPRESSION",
    montecarlo: "TRENDING_COMPRESSION",
    structure:  "TRENDING_COMPRESSION",
    multitf:    "REVERSAL_ZONE",
  };

  // Only signals that have per-expert votes recorded AND a resolved outcome
  const resolvedWithVotes = signalHistory.filter(
    (s) =>
      (s.outcome === "tp_hit" || s.outcome === "sl_hit") &&
      s.expertVotes &&
      s.expertVotes.length > 0
  );
  const resolvedAll = signalHistory.filter(
    (s) => s.outcome === "tp_hit" || s.outcome === "sl_hit"
  );

  const expertIds = Object.keys(EXPERT_NAMES);
  const rankings: ExpertRanking[] = expertIds.map((id) => {
    const currentWeight = currentWeights[id] ?? 0.14;

    if (resolvedWithVotes.length === 0) {
      // No attributed data yet — show weight-based rank, accuracy unknown
      return {
        rank: 0,
        expertId: id,
        expertName: EXPERT_NAMES[id],
        accuracy: 0,                    // 0 = "no data yet", not a fake 50%
        precision: 0,
        totalVotes: 0,
        correctVotes: 0,
        currentWeight,
        bestRegime: EXPERT_BEST_REGIME[id] ?? "TRENDING_EXPANSION",
        worstRegime: EXPERT_WORST_REGIME[id] ?? "REVERSAL_ZONE",
      };
    }

    // Collect signals where this expert voted a directional (non-neutral) opinion
    let totalVotes = 0;
    let correctVotes = 0;

    for (const signal of resolvedWithVotes) {
      const vote = signal.expertVotes!.find((v) => v.expertId === id);
      if (!vote || vote.direction === "neutral") continue; // skip neutral votes

      totalVotes++;
      const expertAgreed = vote.direction === signal.direction;
      const signalWon = signal.outcome === "tp_hit";

      // Correct: expert agreed and signal won, OR expert disagreed and signal lost
      if ((expertAgreed && signalWon) || (!expertAgreed && !signalWon)) {
        correctVotes++;
      }
    }

    const accuracy = totalVotes > 0 ? correctVotes / totalVotes : 0;
    return {
      rank: 0,
      expertId: id,
      expertName: EXPERT_NAMES[id],
      accuracy,
      precision: totalVotes >= 5 ? accuracy : 0,   // precision only meaningful with ≥5 samples
      totalVotes,
      correctVotes,
      currentWeight,
      bestRegime: EXPERT_BEST_REGIME[id] ?? "TRENDING_EXPANSION",
      worstRegime: EXPERT_WORST_REGIME[id] ?? "REVERSAL_ZONE",
    };
  });

  // Sort: experts with data by accuracy desc, then no-data experts by weight desc
  rankings.sort((a, b) => {
    if (a.totalVotes > 0 && b.totalVotes > 0) return b.accuracy - a.accuracy;
    if (a.totalVotes > 0) return -1;
    if (b.totalVotes > 0) return 1;
    return b.currentWeight - a.currentWeight;
  });
  rankings.forEach((r, i) => { r.rank = i + 1; });

  return {
    rankings,
    topExpert: rankings[0]?.expertName ?? "Unknown",
    lastUpdated: now,
    timestamp: now,
  };
}
