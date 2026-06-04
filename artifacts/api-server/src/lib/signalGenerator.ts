import { getLogReturns, getLatestPrice, getCandles } from "./priceBuffer";
import { computeHurst } from "./hurst";
import { runMonteCarlo } from "./montecarlo";
import {
  computeVolatilityAnalysis,
  computeRegime,
  computeFeatureVector,
  computeBayesian,
  updateWinRate,
} from "./analysisEngine";
import { mean, rsi, rollingStd } from "./statistics";
import { logger } from "./logger";

export interface ScoreBreakdown {
  monteCarloProbability: number;
  mlConfidence: number;
  regimeStrength: number;
  priceActionScore: number;
  volatilityContext: number;
  bayesianPosterior: number;
  total: number;
}

export interface TradingSignal {
  id: string;
  direction: "long" | "short" | "neutral";
  entry1: number;
  entry2: number | null;
  takeProfit: number;
  stopLoss: number;
  tpPips: number;
  slPips: number;
  riskRewardRatio: number;
  score: number;
  scoreBreakdown: ScoreBreakdown;
  regime: string;
  hurstExponent: number;
  currentPrice: number;
  timestamp: number;
  expiresAt: number;
}

export interface ExpertVoteSnapshot {
  expertId: string;
  direction: "long" | "short" | "neutral";
}

export interface SignalRecord {
  id: string;
  direction: "long" | "short" | "neutral";
  score: number;
  entry1: number;
  takeProfit: number;
  stopLoss: number;
  regime: string;
  timestamp: number;
  expiresAt: number;
  timeframe: "scalper" | "day" | "swing" | "position" | "composite";
  outcome: "pending" | "tp_hit" | "sl_hit" | "expired";
  /** Per-expert directional votes captured at signal generation time */
  expertVotes?: ExpertVoteSnapshot[];
}

const SIGNAL_EXPIRY_MS = 30 * 60 * 1000;
const MIN_RECORD_INTERVAL_MS = 5 * 60 * 1000;

export const signalHistory: SignalRecord[] = [];

// Per-timeframe deduplication state
const lastRecorded = new Map<string, { direction: string; at: number }>();

function generateId(): string {
  return `sig_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Shared entry point for recording any signal (composite or multi-horizon) to history.
 * Handles deduplication: same direction + same timeframe within MIN_RECORD_INTERVAL_MS
 * won't create a duplicate record.
 */
export function addToSignalHistory(
  record: Omit<SignalRecord, "id" | "outcome"> & { id?: string }
): void {
  const key = record.timeframe;
  const prev = lastRecorded.get(key);
  const directionChanged = prev?.direction !== record.direction;
  const intervalElapsed = !prev || Date.now() - prev.at >= MIN_RECORD_INTERVAL_MS;

  if (!directionChanged && !intervalElapsed) return;

  const full: SignalRecord = {
    ...record,
    id: record.id ?? generateId(),
    outcome: "pending",
  };

  signalHistory.unshift(full);
  if (signalHistory.length > 200) signalHistory.pop();
  lastRecorded.set(key, { direction: record.direction, at: full.timestamp });
}

function mlConfidenceFromFeatures(features: ReturnType<typeof computeFeatureVector>): number {
  const rsiScore = features.rsi14 > 70 || features.rsi14 < 30
    ? 0.8
    : features.rsi14 > 60 || features.rsi14 < 40
    ? 0.6
    : 0.3;

  const momScore = Math.min(1, Math.abs(features.momentum5) / 0.001);
  const zScore = Math.min(1, Math.abs(features.zScore) / 2);
  const ddPenalty = Math.max(0, 1 - features.drawdown * 5);

  return Math.min(1, (rsiScore * 0.3 + momScore * 0.3 + zScore * 0.2 + ddPenalty * 0.2));
}

function priceActionScore(features: ReturnType<typeof computeFeatureVector>): number {
  const mom5 = features.momentum5;
  const mom10 = features.momentum10;

  const aligned = (mom5 > 0 && mom10 > 0) || (mom5 < 0 && mom10 < 0);
  const strength = Math.min(1, (Math.abs(mom5) + Math.abs(mom10)) / 0.002);

  return aligned ? strength : strength * 0.3;
}

function volatilityContext(vol: ReturnType<typeof computeVolatilityAnalysis>): number {
  if (vol.regime === "extreme") return 0.1;
  if (vol.regime === "high") return 0.4;
  if (vol.regime === "normal") return 0.8;
  return 0.6;
}

export function generateSignal(): TradingSignal {
  const priceData = getLatestPrice();
  const { returns } = getLogReturns();
  const now = Date.now();

  if (!priceData || returns.length < 20) {
    const fallbackPrice = priceData?.price ?? 1.0850;
    const PIP = 0.0001;
    return {
      id: generateId(),
      direction: "neutral",
      entry1: fallbackPrice,
      entry2: null,
      takeProfit: fallbackPrice + 15 * PIP,
      stopLoss: fallbackPrice - 10 * PIP,
      tpPips: 15,
      slPips: 10,
      riskRewardRatio: 1.5,
      score: 0,
      scoreBreakdown: {
        monteCarloProbability: 0,
        mlConfidence: 0,
        regimeStrength: 0,
        priceActionScore: 0,
        volatilityContext: 0,
        bayesianPosterior: 0,
        total: 0,
      },
      regime: "unknown",
      hurstExponent: 0.5,
      currentPrice: fallbackPrice,
      timestamp: now,
      expiresAt: now + SIGNAL_EXPIRY_MS,
    };
  }

  const currentPrice = priceData.price;
  const PIP = 0.0001;

  const hurst = computeHurst(returns);
  const vol = computeVolatilityAnalysis();
  const regime = computeRegime();
  const features = computeFeatureVector();

  const atrPips = Math.max(3, vol.atr);
  const tpPips = Math.min(30, Math.max(8, atrPips * 2.0));
  const slPips = Math.min(20, Math.max(5, atrPips * 1.2));

  const mcResult = runMonteCarlo(returns, currentPrice, {
    tpPips,
    slPips,
    horizon: 20,
    paths: 500,
  });

  const mcProb = mcResult.probTakeProfit;
  const mlConf = mlConfidenceFromFeatures(features);
  const regStr = hurst.regimeStrength * (regime.regime !== "volatile" ? 1 : 0.3);
  const paScore = priceActionScore(features);
  const volCtx = volatilityContext(vol);

  const rawSignalStrength =
    0.25 * mcProb +
    0.2 * mlConf +
    0.2 * regStr +
    0.2 * paScore +
    0.15 * volCtx;

  const bayesian = computeBayesian(rawSignalStrength);

  const total =
    0.25 * mcProb +
    0.2 * mlConf +
    0.2 * regStr +
    0.2 * paScore +
    0.1 * volCtx +
    0.05 * bayesian.posterior;

  let direction: "long" | "short" | "neutral";
  const momentum = features.momentum5 + features.momentum10;
  const hurstBias = hurst.regime === "trending" ? Math.sign(momentum) : 0;

  if (total < 0.35 || regime.tradingImplication === "wait") {
    direction = "neutral";
  } else if (hurst.regime === "trending" && hurstBias > 0 && features.rsi14 < 70) {
    direction = "long";
  } else if (hurst.regime === "trending" && hurstBias < 0 && features.rsi14 > 30) {
    direction = "short";
  } else if (hurst.regime === "mean_reverting" && features.rsi14 < 30) {
    direction = "long";
  } else if (hurst.regime === "mean_reverting" && features.rsi14 > 70) {
    direction = "short";
  } else if (momentum > 0 && features.zScore > 0.5 && features.rsi14 < 65) {
    direction = "long";
  } else if (momentum < 0 && features.zScore < -0.5 && features.rsi14 > 35) {
    direction = "short";
  } else {
    direction = "neutral";
  }

  const expiresAt = now + SIGNAL_EXPIRY_MS;
  const entry1 = direction === "long" ? priceData.ask : direction === "short" ? priceData.bid : currentPrice;
  const entry2 = direction !== "neutral" ? entry1 + (direction === "long" ? -1 : 1) * atrPips * 0.5 * PIP : null;
  const takeProfit = direction === "long"
    ? entry1 + tpPips * PIP
    : direction === "short"
    ? entry1 - tpPips * PIP
    : currentPrice + tpPips * PIP;
  const stopLoss = direction === "long"
    ? entry1 - slPips * PIP
    : direction === "short"
    ? entry1 + slPips * PIP
    : currentPrice - slPips * PIP;

  const riskRewardRatio = tpPips / slPips;
  const score = Math.round(Math.min(100, total * 100));

  const breakdown: ScoreBreakdown = {
    monteCarloProbability: mcProb,
    mlConfidence: mlConf,
    regimeStrength: regStr,
    priceActionScore: paScore,
    volatilityContext: volCtx,
    bayesianPosterior: bayesian.posterior,
    total,
  };

  const signal: TradingSignal = {
    id: generateId(),
    direction,
    entry1,
    entry2,
    takeProfit,
    stopLoss,
    tpPips,
    slPips,
    riskRewardRatio,
    score,
    scoreBreakdown: breakdown,
    regime: regime.regime,
    hurstExponent: hurst.hurstExponent,
    currentPrice,
    timestamp: now,
    expiresAt,
  };

  if (direction !== "neutral") {
    addToSignalHistory({
      id: signal.id,
      direction,
      score,
      entry1,
      takeProfit,
      stopLoss,
      regime: regime.regime,
      timestamp: now,
      expiresAt,
      timeframe: "composite",
    });
  }

  logger.info({ direction, score, regime: regime.regime }, "Signal generated");
  return signal;
}

/**
 * Called on every live price tick. Resolves pending signals whose
 * TP, SL, or expiry has been reached.
 *
 * Consolidated: uses the most recent candle's high/low to capture intrabar
 * TP/SL hits that would be missed if checking only the poll-time spot price.
 */
export function updatePendingOutcomes(currentPrice: number): void {
  const now = Date.now();
  const candles = getCandles();
  const lastCandle = candles.length > 0 ? candles[candles.length - 1] : null;

  // Use the union of spot price and last bar's high/low for maximum hit coverage
  const high = lastCandle ? Math.max(currentPrice, lastCandle.high) : currentPrice;
  const low  = lastCandle ? Math.min(currentPrice, lastCandle.low)  : currentPrice;

  for (const record of signalHistory) {
    if (record.outcome !== "pending") continue;

    // Expiry check first
    if (now >= record.expiresAt) {
      record.outcome = "expired";
      logger.info({ id: record.id, direction: record.direction }, "Signal expired");
      continue;
    }

    if (record.direction === "long") {
      if (high >= record.takeProfit) {
        record.outcome = "tp_hit";
        updateWinRate(true);
        logger.info({ id: record.id, high, tp: record.takeProfit }, "TP hit (long, candle high)");
      } else if (low <= record.stopLoss) {
        record.outcome = "sl_hit";
        updateWinRate(false);
        logger.info({ id: record.id, low, sl: record.stopLoss }, "SL hit (long, candle low)");
      }
    } else if (record.direction === "short") {
      if (low <= record.takeProfit) {
        record.outcome = "tp_hit";
        updateWinRate(true);
        logger.info({ id: record.id, low, tp: record.takeProfit }, "TP hit (short, candle low)");
      } else if (high >= record.stopLoss) {
        record.outcome = "sl_hit";
        updateWinRate(false);
        logger.info({ id: record.id, high, sl: record.stopLoss }, "SL hit (short, candle high)");
      }
    }
  }
}

export function getSignalHistory(): SignalRecord[] {
  return [...signalHistory];
}

export function getSignalSummary() {
  const total = signalHistory.length;
  const pending = signalHistory.filter((s) => s.outcome === "pending").length;
  const tpHits = signalHistory.filter((s) => s.outcome === "tp_hit").length;
  const slHits = signalHistory.filter((s) => s.outcome === "sl_hit").length;
  const resolved = tpHits + slHits;
  const winRate = resolved > 0 ? tpHits / resolved : 0;
  const avgScore = total > 0
    ? signalHistory.reduce((a, s) => a + s.score, 0) / total
    : 0;
  const longs = signalHistory.filter((s) => s.direction === "long").length;
  const shorts = signalHistory.filter((s) => s.direction === "short").length;
  const neutrals = signalHistory.filter((s) => s.direction === "neutral").length;

  return {
    totalSignals: total,
    pendingSignals: pending,
    tpHits,
    slHits,
    winRate,
    avgScore,
    longSignals: longs,
    shortSignals: shorts,
    neutralSignals: neutrals,
  };
}
