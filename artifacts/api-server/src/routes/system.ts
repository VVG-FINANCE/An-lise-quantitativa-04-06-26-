import { Router, type IRouter } from "express";
import { getSystemStatus } from "../lib/timeframeEngine";
import { GetSystemStatusResponse } from "@workspace/api-zod";
import { computeAdaptiveRegime } from "../lib/marketRegimeEngine";
import { computeConsensus } from "../lib/consensusEngine";
import { computeExpertVotes } from "../lib/expertSystem";
import { computeHurst } from "../lib/hurst";
import { computeQuantMetrics } from "../lib/quantitativeMetrics";
import { predictML, getModelAccuracy, getTrainingSamples } from "../lib/mlPredictionEngine";
import { detectTrap } from "../lib/trapDetectionEngine";
import { detectAnomalies } from "../lib/anomalyEngine";
import { computeTradeQuality } from "../lib/tradeQualityEngine";
import { findHistoricalPatterns } from "../lib/historicalPatternEngine";
import { computeMarketTrend } from "../lib/marketTrendEngine";
import { getSignalSummary } from "../lib/signalGenerator";
import { getLogReturns } from "../lib/priceBuffer";

const router: IRouter = Router();

router.get("/system/status", (_req, res): void => {
  const status = getSystemStatus();
  const response = GetSystemStatusResponse.parse(status);
  res.json(response);
});

// Phase 14: System Audit — full engine state snapshot for diagnostics/debugging
router.get("/system/audit", (_req, res): void => {
  try {
    const { returns } = getLogReturns();
    const votes = computeExpertVotes();
    const consensus = computeConsensus(votes);
    const regime = computeAdaptiveRegime();
    const hurst = computeHurst(returns);
    const metrics = computeQuantMetrics();
    const ml = predictML();
    const trap = detectTrap();
    const anomaly = detectAnomalies();
    const quality = computeTradeQuality(consensus.direction, 15, 10);
    const patterns = findHistoricalPatterns(3);
    const trend = computeMarketTrend();
    const signalSummary = getSignalSummary();

    res.json({
      timestamp: Date.now(),
      dataPoints: returns.length,
      engines: {
        marketRegime: {
          regime: regime.regime,
          confidence: regime.confidence,
          hurstExponent: regime.hurstExponent,
          tradingBias: regime.tradingBias,
          description: regime.description,
        },
        hurstAnalysis: {
          exponent: hurst.hurstExponent,
          regime: hurst.regime,
          regimeStrength: hurst.regimeStrength,
          confidence: hurst.confidence,
          sampleSize: hurst.sampleSize,
        },
        macroTrend: {
          trend: trend.trend,
          trendScore: trend.trendScore,
          trendStrength: trend.trendStrength,
          priceAboveEMA200: trend.priceAboveEMA200,
          momentum20: trend.momentum20,
          description: trend.description,
        },
        expertConsensus: {
          direction: consensus.direction,
          weightedSignal: consensus.weightedSignal,
          consensusStrength: consensus.consensusStrength,
          disagreementIndex: consensus.disagreementIndex,
          quorumReached: consensus.quorumReached,
          dominantExpert: consensus.dominantExpert,
          expertCount: votes.votes.length,
          voteBreakdown: votes.votes.map((v) => ({
            expert: v.expertName,
            direction: v.direction,
            signal: v.signal,
            weight: v.weight,
          })),
        },
        mlModel: {
          direction: ml.direction,
          probability: ml.probability,
          confidence: ml.confidence,
          accuracy: getModelAccuracy(),
          trainingSamples: getTrainingSamples(),
          topFeatures: ml.featureImportance.slice(0, 3),
        },
        trapDetection: {
          trapDetected: trap.trapDetected,
          trapType: trap.trapType,
          trapProbability: trap.trapProbability,
          description: trap.description,
        },
        anomalyDetection: {
          hasAnomaly: anomaly.hasAnomaly,
          anomalyScore: anomaly.anomalyScore,
          description: anomaly.anomalyDescription,
          reliabilityPenalty: anomaly.reliabilityPenalty,
        },
        tradeQuality: {
          score: quality.score,
          grade: quality.grade,
          recommendation: quality.recommendation,
        },
        historicalPatterns: {
          edge: patterns.historicalEdge,
          confidence: patterns.patternConfidence,
          topPatternSimilarity: patterns.patterns[0]?.similarity ?? 0,
        },
        quantitativeMetrics: {
          sharpeRatio: metrics.sharpeRatio,
          sortinoRatio: metrics.sortinoRatio,
          calmarRatio: metrics.calmarRatio,
          winRate: metrics.winRate,
          profitFactor: metrics.profitFactor,
          maxDrawdownPct: metrics.maxDrawdownPct,
          totalTrades: metrics.totalTrades,
          volatilityAnnualized: metrics.volatilityAnnualized,
        },
        signalHistory: {
          totalSignals: signalSummary.totalSignals,
          pendingSignals: signalSummary.pendingSignals,
          tpHits: signalSummary.tpHits,
          slHits: signalSummary.slHits,
          winRate: signalSummary.winRate,
          avgScore: signalSummary.avgScore,
        },
      },
    });
  } catch (err) {
    res.status(500).json({ error: "Audit engine error", detail: String(err) });
  }
});

export default router;
