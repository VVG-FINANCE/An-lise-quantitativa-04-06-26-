import { computeAdaptiveRegime } from "./marketRegimeEngine";
import { computeConsensus } from "./consensusEngine";
import { computeExpertVotes } from "./expertSystem";
import { computeBayesian } from "./analysisEngine";
import { runMonteCarlo } from "./montecarlo";
import { predictML } from "./mlPredictionEngine";
import { findHistoricalPatterns } from "./historicalPatternEngine";
import { detectAnomalies } from "./anomalyEngine";
import { getLogReturns, getCandles } from "./priceBuffer";

export interface ConfidenceLayer {
  layer: number;
  name: string;
  value: number;
  weight: number;
  contribution: number;
}

export interface ConfidenceBreakdownResult {
  regimeConfidence: number;
  expertConsensus: number;
  bayesianPosterior: number;
  monteCarloProbability: number;
  mlPredictionConfidence: number;
  historicalPatternStrength: number;
  anomalyPenalty: number;
  finalConfidence: number;
  layers: ConfidenceLayer[];
  timestamp: number;
}

export function computeConfidenceBreakdown(): ConfidenceBreakdownResult {
  const now = Date.now();
  const regime = computeAdaptiveRegime();
  const votes = computeExpertVotes();
  const consensus = computeConsensus(votes);
  const bayesian = computeBayesian(Math.abs(consensus.weightedSignal));
  const mlPred = predictML();
  const patterns = findHistoricalPatterns(5);
  const anomaly = detectAnomalies();
  const { returns } = getLogReturns();
  const candles = getCandles();

  let mcProb = 0.5;
  if (returns.length >= 20 && candles.length > 0) {
    const price = candles[candles.length - 1].close;
    const mc = runMonteCarlo(returns, price, { tpPips: 15, slPips: 10, horizon: 20, paths: 300 });
    mcProb = mc.probTakeProfit;
  }

  const layerDefs = [
    { layer: 1, name: "Market Regime", value: regime.confidence, weight: 0.15 },
    { layer: 2, name: "Expert Consensus", value: consensus.consensusStrength, weight: 0.20 },
    { layer: 3, name: "Bayesian Posterior", value: bayesian.posterior, weight: 0.15 },
    { layer: 4, name: "Monte Carlo P(TP)", value: mcProb, weight: 0.15 },
    { layer: 5, name: "ML Prediction", value: mlPred.confidence, weight: 0.12 },
    { layer: 6, name: "Historical Patterns", value: patterns.patternConfidence, weight: 0.08 },
    { layer: 7, name: "Anomaly Reliability", value: anomaly.reliabilityPenalty, weight: 0.15 },
  ];

  const layers: ConfidenceLayer[] = layerDefs.map((l) => ({
    ...l,
    contribution: l.value * l.weight,
  }));

  const rawConfidence = layers.reduce((sum, l) => sum + l.contribution, 0);
  const anomalyPenalty = 1 - anomaly.anomalyScore;
  const finalConfidence = Math.min(0.95, rawConfidence * anomalyPenalty);

  return {
    regimeConfidence: regime.confidence,
    expertConsensus: consensus.consensusStrength,
    bayesianPosterior: bayesian.posterior,
    monteCarloProbability: mcProb,
    mlPredictionConfidence: mlPred.confidence,
    historicalPatternStrength: patterns.patternConfidence,
    anomalyPenalty,
    finalConfidence,
    layers,
    timestamp: now,
  };
}
