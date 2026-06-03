import { getLogReturns, getCandles, getLatestPrice } from "./priceBuffer";
import { computeAdaptiveRegime } from "./marketRegimeEngine";
import { computeExpertVotes } from "./expertSystem";
import { computeConsensus } from "./consensusEngine";
import { findHistoricalPatterns } from "./historicalPatternEngine";
import { computeBayesian } from "./analysisEngine";
import { runMonteCarlo } from "./montecarlo";
import { detectAnomalies } from "./anomalyEngine";
import { predictML } from "./mlPredictionEngine";
import { computeTradeQuality } from "./tradeQualityEngine";
import { detectTrap } from "./trapDetectionEngine";
import { computeConfidenceBreakdown } from "./confidenceBreakdown";
import { computeVolatilityAnalysis } from "./analysisEngine";
import { addToSignalHistory } from "./signalGenerator";
import { logger } from "./logger";

export interface AdaptiveSignal {
  id: string;
  direction: "long" | "short" | "neutral";
  entry: number;
  takeProfit: number;
  stopLoss: number;
  tpPips: number;
  slPips: number;
  expectedMovePips: number;
  riskRewardRatio: number;
  finalScore: number;
  confidence: number;
  regime: string;
  regimeDetail: ReturnType<typeof computeAdaptiveRegime>;
  expertConsensus: ReturnType<typeof computeConsensus>;
  bayesian: ReturnType<typeof computeBayesian>;
  anomaly: ReturnType<typeof detectAnomalies>;
  quality: ReturnType<typeof computeTradeQuality>;
  trap: ReturnType<typeof detectTrap>;
  explanation: string;
  keyFactors: string[];
  warnings: string[];
  currentPrice: number;
  timestamp: number;
  expiresAt: number;
}

function generateId(): string {
  return `adp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function buildExplanation(
  direction: "long" | "short" | "neutral",
  score: number,
  regime: ReturnType<typeof computeAdaptiveRegime>,
  consensus: ReturnType<typeof computeConsensus>,
  bayesian: ReturnType<typeof computeBayesian>,
  mcProb: number,
  tpPips: number,
  slPips: number,
  entry: number
): string {
  if (direction === "neutral") {
    return `No directional signal — ${regime.description}. Consensus disagreement=${(consensus.disagreementIndex * 100).toFixed(0)}%, Bayesian posterior=${(bayesian.posterior * 100).toFixed(0)}%. Wait for clearer setup.`;
  }
  const dirText = direction === "long" ? "LONG" : "SHORT";
  const regText = regime.regime.replace("_", " ");
  const quorum = consensus.quorumReached ? `${consensus.quorumReached ? "quorum reached" : "no quorum"}` : "no quorum";
  const lines = [
    `${dirText} signal (${score}/100): EUR/USD in ${regText} regime (H=${regime.hurstExponent.toFixed(3)}, conf=${(regime.confidence * 100).toFixed(0)}%).`,
    `${consensus.dominantExpert} leads consensus (weighted signal=${(consensus.weightedSignal > 0 ? "+" : "")}${(consensus.weightedSignal * 100).toFixed(0)}%, ${quorum}).`,
    `Monte Carlo: ${(mcProb * 100).toFixed(0)}% P(TP) at ${tpPips.toFixed(1)}p target.`,
    `Bayesian posterior ${(bayesian.posterior * 100).toFixed(0)}% (prior ${(bayesian.prior * 100).toFixed(0)}%).`,
    `Entry ${entry.toFixed(5)} | TP=${tpPips.toFixed(1)}p | SL=${slPips.toFixed(1)}p | RR=${(tpPips / slPips).toFixed(2)}.`,
  ];
  return lines.join(" ");
}

export function computeAdaptiveSignal(): AdaptiveSignal {
  const now = Date.now();
  const EXPIRY_MS = 30 * 60 * 1000;
  const PIP = 0.0001;

  const priceData = getLatestPrice();
  const { returns } = getLogReturns();
  const candles = getCandles();
  const currentPrice = priceData?.price ?? (candles.length > 0 ? candles[candles.length - 1].close : 1.085);

  // Layer 1: Market Regime
  const adaptiveRegime = computeAdaptiveRegime();
  // Layer 7: Volatility + adaptive TP/SL — computed before expert votes so MC Expert uses real targets
  const vol = computeVolatilityAnalysis();
  const atrPips = Math.max(3, vol.atr);

  // Phase 12: expectedMovePips = regime-weighted ATR projection for the signal horizon
  // Uses ATR * regime multiplier as the market's likely 1-bar move estimate
  const expectedMovePips = Math.max(
    5,  // Phase 12: minimum 5 pip rule
    atrPips * adaptiveRegime.suggestedTpMultiplier
  );

  const tpPips = Math.min(
    40,
    Math.max(5, expectedMovePips * 2.0)   // TP = 2x expected move, min 5 pips
  );
  const slPips = Math.min(
    25,
    Math.max(3, expectedMovePips * 1.2)   // SL = 1.2x expected move, min 3 pips
  );
  // Layers 2–3: Expert votes + weights — MC Expert receives real TP/SL
  const votes = computeExpertVotes(tpPips, slPips);
  // Layer 4: Consensus
  const consensus = computeConsensus(votes);
  // Layer 5: Historical Patterns
  const patterns = findHistoricalPatterns(5);
  // Layer 7: Adaptive MC — same params as MC Expert, consistent probability
  let mcProb = 0.5;
  if (returns.length >= 20) {
    const mc = runMonteCarlo(returns, currentPrice, { tpPips, slPips, horizon: 20, paths: 600 });
    mcProb = mc.probTakeProfit;
  }
  // Layer 8: Anomaly
  const anomaly = detectAnomalies();
  // Layer 9: ML Prediction — computed before Bayesian so it can serve as independent evidence
  const mlPred = predictML();
  // Layer 6: Bayesian — uses ML probability as the independent likelihood source.
  // Previously used |consensus.weightedSignal|, which was circular (consensus already in scoring).
  // ML prediction is derived from price features (RSI, momentum, z-score, drawdown) via
  // logistic regression — an algorithmically independent path from the expert consensus.
  const bayesian = computeBayesian(mlPred.probability);
  // Layer 10: Pattern bias — directional signal from KNN historical similarity
  const patternBias = patterns.patternBias;
  const patternDirection: "long" | "short" | "neutral" =
    patternBias > 0.0003 ? "long" : patternBias < -0.0003 ? "short" : "neutral";

  // ─── Direction decision ────────────────────────────────────────────────────
  let direction: "long" | "short" | "neutral" = consensus.direction;
  // If pattern direction agrees with consensus, reinforce; if they conflict, reduce conviction
  if (patternDirection !== "neutral" && patternDirection !== direction && direction !== "neutral") {
    // Historical patterns contradict consensus — step down to neutral unless strong consensus
    if (consensus.consensusStrength < 0.5) {
      direction = "neutral";
    }
  }

  // Override to neutral on very high disagreement or anomaly + no quorum
  if (consensus.disagreementIndex > 0.7 && !consensus.quorumReached) {
    direction = "neutral";
  }
  if (anomaly.hasAnomaly && anomaly.anomalyScore > 0.7) {
    direction = "neutral";
  }
  if (adaptiveRegime.tradingBias === "avoid") {
    direction = "neutral";
  }

  // ─── Scoring (composite across all layers) ────────────────────────────────
  // Pattern agreement bonus: add when historical patterns align with consensus
  const patternAgreementBonus =
    direction !== "neutral" && patternDirection === direction
      ? patterns.patternConfidence * 5
      : 0;

  const scores = {
    regime: adaptiveRegime.confidence * 15,
    expertConsensus: consensus.consensusStrength * 20,
    bayesian: bayesian.posterior * 15,
    monteCarlo: mcProb * 15,
    ml: mlPred.confidence * 10,
    patterns: patterns.patternConfidence * 5 + patternAgreementBonus,
    anomalyBonus: (1 - anomaly.anomalyScore) * 7,
    quorumBonus: consensus.quorumReached ? 5 : 0,
    rrBonus: (tpPips / slPips >= 1.5 ? 3 : 0),
  };
  const rawScore = Object.values(scores).reduce((a, b) => a + b, 0);
  const anomalyPenalty = anomaly.reliabilityPenalty;
  const finalScore = Math.min(100, Math.round(rawScore * anomalyPenalty));
  const confidence = Math.min(0.95, (finalScore / 100) * anomalyPenalty);

  // Layer 18: Trade quality
  const quality = computeTradeQuality(direction, tpPips, slPips);
  // Layer 20: Trap detection
  const trap = detectTrap();

  // Reduce score on traps
  const adjustedScore = trap.trapDetected
    ? Math.round(finalScore * (1 - trap.trapProbability * 0.4))
    : finalScore;

  // ─── Entry / TP / SL ─────────────────────────────────────────────────────
  const entry =
    direction === "long"
      ? currentPrice + 0.5 * PIP
      : direction === "short"
      ? currentPrice - 0.5 * PIP
      : currentPrice;
  const takeProfit =
    direction === "long" ? entry + tpPips * PIP : direction === "short" ? entry - tpPips * PIP : entry + tpPips * PIP;
  const stopLoss =
    direction === "long" ? entry - slPips * PIP : direction === "short" ? entry + slPips * PIP : entry - slPips * PIP;
  const rr = tpPips / slPips;

  // ─── Key factors & warnings ───────────────────────────────────────────────
  const keyFactors: string[] = [];
  if (adaptiveRegime.confidence > 0.6) keyFactors.push(`${adaptiveRegime.regime} regime (conf=${(adaptiveRegime.confidence * 100).toFixed(0)}%)`);
  if (consensus.quorumReached) keyFactors.push(`Expert quorum: ${consensus.dominantExpert} leads`);
  if (mcProb > 0.6 || mcProb < 0.4) keyFactors.push(`Monte Carlo P(TP)=${(mcProb * 100).toFixed(0)}%`);
  if (keyFactors.length < 3) keyFactors.push(`Bayesian posterior ${(bayesian.posterior * 100).toFixed(0)}%`);
  if (keyFactors.length < 3) keyFactors.push(`${adaptiveRegime.tradingBias.replace("_", " ")} bias (vol pct ${(adaptiveRegime.volatilityPercentile * 100).toFixed(0)}%)`);
  if (keyFactors.length < 3) keyFactors.push(`Anomaly reliability ${(anomaly.reliabilityPenalty * 100).toFixed(0)}%`);

  const warnings: string[] = [];
  if (trap.trapDetected) warnings.push(`⚠ ${trap.trapType.replace("_", " ").toUpperCase()}: ${trap.description}`);
  if (anomaly.hasAnomaly) warnings.push(`⚠ Anomaly (score=${(anomaly.anomalyScore * 100).toFixed(0)}%): ${anomaly.anomalyDescription}`);
  if (!consensus.quorumReached) warnings.push("Expert quorum not reached — lower conviction");
  if (vol.regime === "extreme") warnings.push("Extreme volatility — increase stop loss buffer");

  const explanation = buildExplanation(direction, adjustedScore, adaptiveRegime, consensus, bayesian, mcProb, tpPips, slPips, entry);

  const signal: AdaptiveSignal = {
    id: generateId(),
    direction,
    entry,
    takeProfit,
    stopLoss,
    tpPips,
    slPips,
    expectedMovePips,
    riskRewardRatio: rr,
    finalScore: adjustedScore,
    confidence,
    regime: adaptiveRegime.regime,
    regimeDetail: adaptiveRegime,
    expertConsensus: consensus,
    bayesian,
    anomaly,
    quality,
    trap,
    explanation,
    keyFactors: keyFactors.slice(0, 3),
    warnings,
    currentPrice,
    timestamp: now,
    expiresAt: now + EXPIRY_MS,
  };

  if (direction !== "neutral" && adjustedScore >= 40) {
    addToSignalHistory({
      id: signal.id,
      direction,
      score: adjustedScore,
      entry1: entry,
      takeProfit,
      stopLoss,
      regime: adaptiveRegime.regime,
      timestamp: now,
      expiresAt: now + EXPIRY_MS,
      timeframe: "composite",
      expertVotes: votes.votes.map((v) => ({ expertId: v.expertId, direction: v.direction })),
    });
  }

  logger.info({ direction, score: adjustedScore, regime: adaptiveRegime.regime }, "Adaptive signal generated");
  return signal;
}
