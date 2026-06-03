import { getLogReturns, getCandles } from "./priceBuffer";
import {
  getM5Candles,
  getM15Candles,
  getH1Candles,
  getWarmStartFactor,
  getSystemStatus,
} from "./timeframeEngine";
import { computeHurst } from "./hurst";
import { runMonteCarlo } from "./montecarlo";
import { computeVolatilityAnalysis, computeRegime } from "./analysisEngine";
import { computeAdaptiveRegime } from "./marketRegimeEngine";
import { computeExpertVotes } from "./expertSystem";
import { computeConsensus } from "./consensusEngine";
import { rsi } from "./statistics";
import type { OhlcCandle } from "./persistence";

export type TradingProfile = "SCALPER" | "DAY" | "SWING" | "POSITION";

export interface ProfileSignal {
  profile: TradingProfile;
  timeframe: "M1" | "M5" | "M15" | "H1";
  direction: "long" | "short" | "neutral";
  entry: number;
  takeProfit: number;
  stopLoss: number;
  tpPips: number;
  slPips: number;
  riskRewardRatio: number;
  score: number;
  confidence: number;
  regime: string;
  isActive: boolean;
  requiredBars: number;
  availableBars: number;
  explanation: string;
  timestamp: number;
}

export interface ProfileSignalResult {
  scalper: ProfileSignal;
  day: ProfileSignal;
  swing: ProfileSignal;
  position: ProfileSignal;
  overallRegime: string;
  systemReady: boolean;
  timestamp: number;
}

const PROFILE_CONFIG: Record<TradingProfile, {
  timeframe: "M1" | "M5" | "M15" | "H1";
  tpBase: number;
  slBase: number;
  tpMax: number;
  slMax: number;
  requiredBars: number;
  atrTpMult: number;
  atrSlMult: number;
}> = {
  SCALPER: {
    timeframe: "M1",
    tpBase: 8,
    slBase: 5,
    tpMax: 15,
    slMax: 8,
    requiredBars: 50,
    atrTpMult: 1.5,
    atrSlMult: 1.0,
  },
  DAY: {
    timeframe: "M5",
    tpBase: 15,
    slBase: 10,
    tpMax: 30,
    slMax: 18,
    requiredBars: 100,
    atrTpMult: 2.0,
    atrSlMult: 1.3,
  },
  SWING: {
    timeframe: "M15",
    tpBase: 30,
    slBase: 18,
    tpMax: 60,
    slMax: 35,
    requiredBars: 50,
    atrTpMult: 2.5,
    atrSlMult: 1.5,
  },
  POSITION: {
    timeframe: "H1",
    tpBase: 60,
    slBase: 35,
    tpMax: 120,
    slMax: 60,
    requiredBars: 20,
    atrTpMult: 3.0,
    atrSlMult: 2.0,
  },
};

function getCandlesForProfile(profile: TradingProfile): OhlcCandle[] {
  switch (profile) {
    case "SCALPER": return getCandles();
    case "DAY": return getM5Candles();
    case "SWING": return getM15Candles();
    case "POSITION": return getH1Candles();
  }
}

function getReturnsForCandles(candles: OhlcCandle[]): number[] {
  if (candles.length < 2) return [];
  const r: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const ret = Math.log(candles[i].close / candles[i - 1].close);
    if (isFinite(ret)) r.push(ret);
  }
  return r;
}

function buildProfileSignal(
  profile: TradingProfile,
  adaptiveRegime: ReturnType<typeof computeAdaptiveRegime>,
  consensus: ReturnType<typeof computeConsensus>,
  warmStartFactor: number,
  now: number
): ProfileSignal {
  const cfg = PROFILE_CONFIG[profile];
  const candles = getCandlesForProfile(profile);
  const returns = getReturnsForCandles(candles);
  const isActive = candles.length >= cfg.requiredBars;
  const PIP = 0.0001;

  if (!isActive || returns.length < 20) {
    const price = candles.length > 0 ? candles[candles.length - 1].close : 1.085;
    return {
      profile,
      timeframe: cfg.timeframe,
      direction: "neutral",
      entry: price,
      takeProfit: price + cfg.tpBase * PIP,
      stopLoss: price - cfg.slBase * PIP,
      tpPips: cfg.tpBase,
      slPips: cfg.slBase,
      riskRewardRatio: cfg.tpBase / cfg.slBase,
      score: 0,
      confidence: 0,
      regime: adaptiveRegime.regime,
      isActive,
      requiredBars: cfg.requiredBars,
      availableBars: candles.length,
      explanation: `Warming up — need ${cfg.requiredBars - candles.length} more ${cfg.timeframe} bars`,
      timestamp: now,
    };
  }

  const hurst = computeHurst(returns);
  const vol = computeVolatilityAnalysis();
  const atrPips = Math.max(3, vol.atr);

  const tpPips = Math.min(
    cfg.tpMax,
    Math.max(cfg.tpBase, atrPips * cfg.atrTpMult * adaptiveRegime.suggestedTpMultiplier)
  );
  const slPips = Math.min(
    cfg.slMax,
    Math.max(cfg.slBase, atrPips * cfg.atrSlMult * adaptiveRegime.suggestedSlMultiplier)
  );

  const mc = runMonteCarlo(returns, candles[candles.length - 1].close, {
    tpPips,
    slPips,
    horizon: Math.min(20, Math.floor(cfg.requiredBars / 3)),
    paths: 300,
  });

  const rsiVal = rsi(returns, 14);
  const direction = consensus.direction;

  const mcScore = mc.probTakeProfit * 30;
  const consensusScore = Math.abs(consensus.weightedSignal) * 25;
  const regimeScore = adaptiveRegime.confidence * 20;
  const rsiScore = (direction === "long" && rsiVal < 60) || (direction === "short" && rsiVal > 40) ? 15 : 8;
  const warmBonus = warmStartFactor * 10;
  const rawScore = mcScore + consensusScore + regimeScore + rsiScore + warmBonus;
  const score = Math.min(100, Math.round(rawScore));

  const currentPrice = candles[candles.length - 1].close;
  const entry =
    direction === "long"
      ? currentPrice + 0.5 * PIP
      : direction === "short"
      ? currentPrice - 0.5 * PIP
      : currentPrice;

  const takeProfit =
    direction === "long" ? entry + tpPips * PIP : entry - tpPips * PIP;
  const stopLoss =
    direction === "long" ? entry - slPips * PIP : entry + slPips * PIP;
  const riskRewardRatio = tpPips / slPips;
  const confidence = Math.min(1, (score / 100) * warmStartFactor);

  const explanation = `${profile}: ${direction.toUpperCase()} @ ${entry.toFixed(5)}, TP=${tpPips.toFixed(1)}p, SL=${slPips.toFixed(1)}p, RR=${riskRewardRatio.toFixed(2)}, Score=${score}, Regime=${adaptiveRegime.regime}`;

  return {
    profile,
    timeframe: cfg.timeframe,
    direction,
    entry,
    takeProfit,
    stopLoss,
    tpPips,
    slPips,
    riskRewardRatio,
    score,
    confidence,
    regime: adaptiveRegime.regime,
    isActive,
    requiredBars: cfg.requiredBars,
    availableBars: candles.length,
    explanation,
    timestamp: now,
  };
}

export function computeProfileSignals(): ProfileSignalResult {
  const now = Date.now();
  const adaptiveRegime = computeAdaptiveRegime();
  const expertVotes = computeExpertVotes();
  const consensus = computeConsensus(expertVotes);
  const warmStartFactor = getWarmStartFactor();
  const status = getSystemStatus();

  const scalper = buildProfileSignal("SCALPER", adaptiveRegime, consensus, warmStartFactor, now);
  const day = buildProfileSignal("DAY", adaptiveRegime, consensus, warmStartFactor, now);
  const swing = buildProfileSignal("SWING", adaptiveRegime, consensus, warmStartFactor, now);
  const position = buildProfileSignal("POSITION", adaptiveRegime, consensus, warmStartFactor, now);

  return {
    scalper,
    day,
    swing,
    position,
    overallRegime: adaptiveRegime.regime,
    systemReady: status.bootstrapped && warmStartFactor > 0.5,
    timestamp: now,
  };
}
