import { Router } from "express";
import { computeAdaptiveRegime } from "../lib/marketRegimeEngine";
import { computeExpertVotes } from "../lib/expertSystem";
import { computeConsensus } from "../lib/consensusEngine";
import { findHistoricalPatterns } from "../lib/historicalPatternEngine";
import { detectAnomalies } from "../lib/anomalyEngine";
import { computeQuantMetrics } from "../lib/quantitativeMetrics";
import { computeTradeQuality } from "../lib/tradeQualityEngine";
import { computeExpectancy } from "../lib/expectancyEngine";
import { detectTrap } from "../lib/trapDetectionEngine";
import { computeConfidenceBreakdown } from "../lib/confidenceBreakdown";
import { simulateDecision } from "../lib/decisionSimulator";
import { computeAdaptiveSignal } from "../lib/adaptiveSignalEngine";
import { computeProfileSignals } from "../lib/tradingProfileEngine";
import { computePerformanceMetrics } from "../lib/performanceEngine";
import { computeExpertRankings } from "../lib/expertRankingEngine";
import { computeRegimePerformance } from "../lib/regimePerformanceEngine";
import { computeBayesian, computeVolatilityAnalysis } from "../lib/analysisEngine";

const router = Router();

// Layer 1: Adaptive Regime
router.get("/analysis/adaptive-regime", (_req, res) => {
  res.json(computeAdaptiveRegime());
});

// Layers 2-3: Expert votes with weights
router.get("/analysis/experts", (_req, res) => {
  res.json(computeExpertVotes());
});

// Layer 4: Consensus
router.get("/analysis/consensus", (_req, res) => {
  const votes = computeExpertVotes();
  res.json(computeConsensus(votes));
});

// Layer 5: Historical Patterns
router.get("/analysis/patterns", (_req, res) => {
  res.json(findHistoricalPatterns(5));
});

// Layer 6: Bayesian (overrides analysis router)
router.get("/analysis/bayesian", (_req, res) => {
  const votes = computeExpertVotes();
  const consensus = computeConsensus(votes);
  res.json(computeBayesian(Math.abs(consensus.weightedSignal)));
});

// Layer 8: Anomaly Detection
router.get("/analysis/anomaly", (_req, res) => {
  res.json(detectAnomalies());
});

// Layer 11: Quantitative Metrics
router.get("/analysis/quantmetrics", (_req, res) => {
  res.json(computeQuantMetrics());
});

// Layer 18: Trade Quality
router.get("/analysis/quality", (_req, res) => {
  const votes = computeExpertVotes();
  const consensus = computeConsensus(votes);
  const regime = computeAdaptiveRegime();
  const vol = computeVolatilityAnalysis();
  const atr = Math.max(3, vol.atr);
  const tpPips = Math.max(10, atr * 2.0 * regime.suggestedTpMultiplier);
  const slPips = Math.max(5, atr * 1.2 * regime.suggestedSlMultiplier);
  res.json(computeTradeQuality(consensus.direction, tpPips, slPips));
});

// Layer 19: Expectancy
router.get("/analysis/expectancy", (_req, res) => {
  res.json(computeExpectancy());
});

// Layer 20: Trap Detection
router.get("/analysis/trap", (_req, res) => {
  res.json(detectTrap());
});

// Layer 22: Confidence Breakdown
router.get("/analysis/breakdown", (_req, res) => {
  res.json(computeConfidenceBreakdown());
});

// Layer 25: Decision Simulator
router.get("/analysis/simulate", (req, res) => {
  const tpPips = parseFloat(String(req.query["tp_pips"])) || 15;
  const slPips = parseFloat(String(req.query["sl_pips"])) || 10;
  const horizon = parseInt(String(req.query["horizon"])) || 20;
  res.json(simulateDecision(tpPips, slPips, horizon));
});

// Layer 26: Full Adaptive Signal
router.get("/signals/adaptive", (_req, res) => {
  res.json(computeAdaptiveSignal());
});

// Layer 13: Profile Signals
router.get("/signals/profiles", (_req, res) => {
  res.json(computeProfileSignals());
});

// Layer 17: Performance Metrics
router.get("/performance/metrics", (_req, res) => {
  res.json(computePerformanceMetrics());
});

// Layer 23: Expert Rankings
router.get("/performance/experts", (_req, res) => {
  res.json(computeExpertRankings());
});

// Layer 24: Regime Performance
router.get("/performance/regimes", (_req, res) => {
  res.json(computeRegimePerformance());
});

export default router;
