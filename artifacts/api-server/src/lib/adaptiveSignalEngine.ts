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
import { computeMarketTrend } from "./marketTrendEngine";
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
  entry: number,
  trendScore: number
): string {
  if (direction === "neutral") {
    return `No directional signal — ${regime.description}. Consensus disagreement=${(consensus.disagreementIndex * 100).toFixed(0)}%, Bayesian posterior=${(bayesian.posterior * 100).toFixed(0)}%. Wait for clearer setup.`;
  }
  const dirText = direction === "long" ? "LONG" : "SHORT";
  const regText = regime.regime.replace("_", " ");
  const quorum = consensus.quorumReached ? "quorum reached" : "no quorum";
  const trendText = trendScore > 40 ? "STRONG BULL" : trendScore > 0 ? "BULL" : trendScore < -40 ? "STRONG BEAR" : "BEAR";
  const lines = [
    `${dirText} signal (${score}/100): EUR/USD in ${regText} regime (H=${regime.hurstExponent.toFixed(3)}, conf=${(regime.confidence * 100).toFixed(0)}%).`,
    `${consensus.dominantExpert} leads consensus (weighted signal=${consensus.weightedSignal >= 0 ? "+" : ""}${(consensus.weightedSignal * 100).toFixed(0)}%, ${quorum}).`,
    `Monte Carlo: ${(mcProb * 100).toFixed(0)}% P(TP) at ${tpPips.toFixed(1)}p target. Macro trend: ${trendText} (score ${trendScore >= 0 ? "+" : ""}${trendScore}).`,
    `Bayesian posterior ${(bayesian.posterior * 100).toFixed(0)}% (prior ${(bayesian.prior * 100).toFixed(0)}%).`,
    `Entry ${entry.toFixed(5)} | TP=${tpPips.toFixed(1)}p | SL=${slPips.toFixed(1)}p | RR=${(tpPips / slPips).toFixed(2)}.`,
  ];
  return lines.join(" ");
}

// ─── Adaptive expiration based on ATR and regime ──────────────────────────────
// Replaces fixed 30-minute expiry with a market-aware estimate.
// Formula: (tpPips / atrPips) * 20 * regimeFactor minutes, clamped 30–480 min.
function computeAdaptiveExpiryMs(tpPips: number, atrPips: number, regime: string): number {
  const regimeFactor =
    regime === "TRENDING_EXPANSION" ? 1.5 :
    regime === "TRENDING_COMPRESSION" ? 2.0 :
    regime === "REVERSAL_ZONE" ? 1.2 :
    regime === "RANGE_EXPANSION" ? 2.5 :
    3.0; // RANGE_COMPRESSION — slowest movement expected
  const expiryMinutes = Math.max(30, Math.min(480, (tpPips / Math.max(0.5, atrPips)) * 20 * regimeFactor));
  return Math.round(expiryMinutes * 60 * 1000);
}

export function computeAdaptiveSignal(): AdaptiveSignal {
  const now = Date.now();
  const PIP = 0.0001;

  const priceData = getLatestPrice();
  const { returns } = getLogReturns();
  const candles = getCandles();
  const currentPrice = priceData?.price ?? (candles.length > 0 ? candles[candles.length - 1].close : 1.085);

  // Layer 1: Market Regime
  const adaptiveRegime = computeAdaptiveRegime();
  // Layer 7: Volatility + adaptive TP/SL
  const vol = computeVolatilityAnalysis();
  const atrPips = Math.max(3, vol.atr);

  // Phase 12: expectedMovePips = regime-weighted ATR projection
  const expectedMovePips = Math.max(5, atrPips * adaptiveRegime.suggestedTpMultiplier);
  const tpPips = Math.min(40, Math.max(5, expectedMovePips * 2.0));
  const slPips = Math.min(25, Math.max(3, expectedMovePips * 1.2));

  // Consolidated: adaptive expiry (ATR + regime based) replaces fixed 30 min
  const EXPIRY_MS = computeAdaptiveExpiryMs(tpPips, atrPips, adaptiveRegime.regime);

  // Phase 4 (Consolidated): Macro Market Trend — now influences direction and scoring
  const marketTrend = computeMarketTrend();

  // Layers 2–3: Expert votes + weights
  const votes = computeExpertVotes(tpPips, slPips);
  // Layer 4: Consensus (STRICT_QUORUM_MODE enforced inside)
  const consensus = computeConsensus(votes);
  // Layer 5: Historical Patterns
  const patterns = findHistoricalPatterns(5);

  // Layer 7: Adaptive MC — spread-adjusted targets + regime-conditional pool + adaptive horizon
  let mcProb = 0.5;
  if (returns.length >= 20) {
    // Consolidated: subtract half-spread from effective TP, add to SL (spread is a cost)
    const spreadPips = (priceData?.spread ?? 0.0001) / PIP;
    const mcTpPips = Math.max(3, tpPips - spreadPips * 0.5);
    const mcSlPips = slPips + spreadPips * 0.5;
    // Adaptive horizon: use the signal's expiry window (in M1 bars) instead of fixed 20.
    // For EUR/USD M1: sqrt(20) bars ≈ 2.2 pips expected move — too small for 10p TP.
    // Using the adaptive expiry (e.g. 200 bars) gives statistically meaningful P(TP).
    const expiryBars = Math.round(EXPIRY_MS / 60000); // 1 M1 bar = 1 min
    const mcHorizon = Math.min(300, Math.max(30, expiryBars));
    const mcPaths = mcHorizon > 100 ? 300 : 600; // fewer paths for longer horizons
    const mc = runMonteCarlo(returns, currentPrice, {
      tpPips: mcTpPips,
      slPips: mcSlPips,
      horizon: mcHorizon,
      paths: mcPaths,
      regime: adaptiveRegime.regime, // Consolidated: regime-conditional pool
    });
    mcProb = mc.probTakeProfit;
  }

  // Layer 8: Anomaly
  const anomaly = detectAnomalies();
  // Layer 9: ML Prediction
  const mlPred = predictML();
  // Layer 6: Bayesian — uses ML probability as independent likelihood source
  const bayesian = computeBayesian(mlPred.probability);
  // Layer 10: Pattern bias
  const patternBias = patterns.patternBias;
  const patternDirection: "long" | "short" | "neutral" =
    patternBias > 0.0003 ? "long" : patternBias < -0.0003 ? "short" : "neutral";

  // ─── Direction decision ────────────────────────────────────────────────────
  let direction: "long" | "short" | "neutral" = consensus.direction;

  // Pattern contradiction step-down
  if (patternDirection !== "neutral" && patternDirection !== direction && direction !== "neutral") {
    if (consensus.consensusStrength < 0.5) direction = "neutral";
  }

  // Override to neutral on high disagreement or critical anomaly
  if (consensus.disagreementIndex > 0.7 && !consensus.quorumReached) direction = "neutral";
  if (anomaly.hasAnomaly && anomaly.anomalyScore > 0.7) direction = "neutral";
  if (adaptiveRegime.tradingBias === "avoid") direction = "neutral";

  // Consolidated Phase 4: MarketTrend veto
  // When direction strongly opposes macro trend with high alignment strength, step down.
  const trendOpposed = direction !== "neutral" && (
    (direction === "long" && marketTrend.trendScore < -30) ||
    (direction === "short" && marketTrend.trendScore > 30)
  );
  if (trendOpposed && marketTrend.trendStrength > 0.75) {
    direction = "neutral";
  }

  // ─── Scoring ───────────────────────────────────────────────────────────────
  const trendAligned = direction !== "neutral" && (
    (direction === "long" && marketTrend.trendScore > 20) ||
    (direction === "short" && marketTrend.trendScore < -20)
  );
  const trendDisagrees = direction !== "neutral" && (
    (direction === "long" && marketTrend.trendScore < -20) ||
    (direction === "short" && marketTrend.trendScore > 20)
  );

  const patternAgreementBonus =
    direction !== "neutral" && patternDirection === direction
      ? patterns.patternConfidence * 5 : 0;

  const scores = {
    regime:          adaptiveRegime.confidence * 15,
    expertConsensus: consensus.consensusStrength * 20,
    bayesian:        bayesian.posterior * 15,
    monteCarlo:      mcProb * 15,
    ml:              mlPred.confidence * 10,
    patterns:        patterns.patternConfidence * 5 + patternAgreementBonus,
    anomalyBonus:    (1 - anomaly.anomalyScore) * 7,
    quorumBonus:     consensus.quorumReached ? 5 : 0,
    rrBonus:         (tpPips / slPips >= 1.5 ? 3 : 0),
    // Consolidated: MarketTrend alignment score (+8 aligned, -5 opposed)
    trendAlignment:  trendAligned
      ? marketTrend.trendStrength * 8
      : trendDisagrees
      ? -marketTrend.trendStrength * 5
      : 0,
  };
  const rawScore = Object.values(scores).reduce((a, b) => a + b, 0);
  const anomalyPenalty = anomaly.reliabilityPenalty;
  const finalScore = Math.min(100, Math.max(0, Math.round(rawScore * anomalyPenalty)));
  const confidence = Math.min(0.95, (finalScore / 100) * anomalyPenalty);

  // Layer 18: Trade quality
  const quality = computeTradeQuality(direction, tpPips, slPips);
  // Layer 20: Trap detection
  const trap = detectTrap();

  const adjustedScore = trap.trapDetected
    ? Math.round(finalScore * (1 - trap.trapProbability * 0.4))
    : finalScore;

  // ─── Entry / TP / SL ──────────────────────────────────────────────────────
  const entry =
    direction === "long"
      ? currentPrice + 0.5 * PIP
      : direction === "short"
      ? currentPrice - 0.5 * PIP
      : currentPrice;
  const takeProfit =
    direction === "long" ? entry + tpPips * PIP :
    direction === "short" ? entry - tpPips * PIP :
    entry + tpPips * PIP;
  const stopLoss =
    direction === "long" ? entry - slPips * PIP :
    direction === "short" ? entry + slPips * PIP :
    entry - slPips * PIP;
  const rr = tpPips / slPips;

  // ─── Key factors & warnings ───────────────────────────────────────────────
  const keyFactors: string[] = [];
  if (adaptiveRegime.confidence > 0.5) keyFactors.push(`${adaptiveRegime.regime.replace(/_/g, " ")} regime (conf=${(adaptiveRegime.confidence * 100).toFixed(0)}%)`);
  if (consensus.quorumReached) keyFactors.push(`Expert quorum: ${consensus.dominantExpert} leads`);
  if (keyFactors.length < 3) keyFactors.push(`Trend: ${marketTrend.trend.replace(/_/g, " ")} (score ${marketTrend.trendScore >= 0 ? "+" : ""}${marketTrend.trendScore})`);
  if (keyFactors.length < 3) keyFactors.push(`Monte Carlo P(TP)=${(mcProb * 100).toFixed(0)}%`);
  if (keyFactors.length < 3) keyFactors.push(`Bayesian posterior ${(bayesian.posterior * 100).toFixed(0)}%`);

  const warnings: string[] = [];
  if (trap.trapDetected) warnings.push(`⚠ ${trap.trapType.replace(/_/g, " ").toUpperCase()}: ${trap.description}`);
  if (anomaly.hasAnomaly) warnings.push(`⚠ Anomaly (score=${(anomaly.anomalyScore * 100).toFixed(0)}%): ${anomaly.anomalyDescription}`);
  if (!consensus.quorumReached) warnings.push("Expert quorum not reached — lower conviction");
  if (vol.regime === "extreme") warnings.push("Extreme volatility — increase stop loss buffer");
  if (trendOpposed) warnings.push(`⚠ Direction opposes macro trend (${marketTrend.trend}) — downgraded`);

  const explanation = buildExplanation(direction, adjustedScore, adaptiveRegime, consensus, bayesian, mcProb, tpPips, slPips, entry, marketTrend.trendScore);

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

  logger.info({ direction, score: adjustedScore, regime: adaptiveRegime.regime, trendScore: marketTrend.trendScore, expiryMin: Math.round(EXPIRY_MS / 60000) }, "Adaptive signal generated");
  return signal;
}
