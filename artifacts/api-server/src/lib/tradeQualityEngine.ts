import { computeAdaptiveRegime } from "./marketRegimeEngine";
import { computeConsensus } from "./consensusEngine";
import { computeExpertVotes } from "./expertSystem";
import { computeBayesian } from "./analysisEngine";
import { computeVolatilityAnalysis } from "./analysisEngine";
import { detectTrap } from "./trapDetectionEngine";
import { runMonteCarlo } from "./montecarlo";
import { getLogReturns, getCandles } from "./priceBuffer";

export interface TradeQuality {
  score: number;
  grade: "A" | "B" | "C" | "D" | "F";
  rrScore: number;
  regimeAlignmentScore: number;
  expertConsensusScore: number;
  bayesianScore: number;
  recommendation: string;
  timestamp: number;
}

export function computeTradeQuality(
  direction: "long" | "short" | "neutral",
  tpPips: number,
  slPips: number
): TradeQuality {
  const now = Date.now();
  const regime = computeAdaptiveRegime();
  const votes = computeExpertVotes();
  const consensus = computeConsensus(votes);
  const bayesian = computeBayesian(Math.abs(consensus.weightedSignal));
  const vol = computeVolatilityAnalysis();

  // Phase 7: NEUTRAL direction → zero score immediately
  if (direction === "neutral") {
    return {
      score: 0,
      grade: "F",
      rrScore: 0,
      regimeAlignmentScore: 0,
      expertConsensusScore: 0,
      bayesianScore: 0,
      recommendation: "No directional signal — avoid entry",
      timestamp: now,
    };
  }

  const rr = slPips > 0 ? tpPips / slPips : 1;
  const rrScore = Math.min(25, (rr >= 2.0 ? 25 : rr >= 1.5 ? 20 : rr >= 1.0 ? 12 : 6));

  // regimeFit: true only when regime supports trading (not "avoid").
  // At this point direction is already narrowed to "long" | "short" by the neutral guard above.
  const regimeFit = regime.tradingBias !== "avoid";
  const volatilityFit = vol.regime !== "extreme";
  // Scale regime bonus by actual regime confidence — not just a binary on/off
  const regimeAlignmentScore = Math.round(
    regime.confidence * 15 +
    (regimeFit ? regime.confidence * 7 : 0) +
    (volatilityFit ? 3 : 0)
  );

  const expertAligned = direction === consensus.direction;
  const expertConsensusScore = Math.round(
    consensus.consensusStrength * 15 +
    (consensus.quorumReached ? 5 : 0) +
    (expertAligned ? 5 : 0)
  );

  const bayesianScore = Math.round(bayesian.posterior * 20 + (bayesian.confidence === "very_high" ? 5 : 0));

  const raw = rrScore + Math.min(25, regimeAlignmentScore) + Math.min(25, expertConsensusScore) + Math.min(25, bayesianScore);

  // Phase 7: Apply mandatory penalizations
  let penalty = 0;

  // -40 pts: no quorum
  if (!consensus.quorumReached) penalty += 40;

  // -30 pts: MC P(TP) < 50%
  const { returns } = getLogReturns();
  const candles = getCandles();
  if (returns.length >= 20 && candles.length > 0) {
    const mc = runMonteCarlo(returns, candles[candles.length - 1].close, {
      tpPips, slPips, horizon: 20, paths: 200,
    });
    if (mc.probTakeProfit < 0.5) penalty += 30;
  }

  // -20 pts: Bayesian posterior < 50%
  if (bayesian.posterior < 0.5) penalty += 20;

  // -50 pts: trap detected
  const trap = detectTrap();
  if (trap.trapDetected) penalty += 50;

  // -30 pts: regime incompatible with direction
  const regimeIncompatible =
    (regime.tradingBias === "avoid") ||
    (regime.tradingBias === "range_trade" && regime.confidence > 0.7) ||
    (!regimeFit && regime.confidence > 0.6);
  if (regimeIncompatible) penalty += 30;

  const score = Math.min(100, Math.max(0, raw - penalty));

  const grade: "A" | "B" | "C" | "D" | "F" =
    score >= 85 ? "A" : score >= 70 ? "B" : score >= 55 ? "C" : score >= 40 ? "D" : "F";

  const recommendation =
    grade === "A" ? "Excellent setup — full position size recommended"
    : grade === "B" ? "Good setup — standard position size"
    : grade === "C" ? "Average setup — reduce size by 25%"
    : grade === "D" ? "Marginal setup — half position at most"
    : "Poor setup — avoid or paper trade only";

  return {
    score,
    grade,
    rrScore,
    regimeAlignmentScore: Math.min(25, regimeAlignmentScore),
    expertConsensusScore: Math.min(25, expertConsensusScore),
    bayesianScore: Math.min(25, bayesianScore),
    recommendation,
    timestamp: now,
  };
}
