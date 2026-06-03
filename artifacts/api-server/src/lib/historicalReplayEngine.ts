// Phase 3: Historical Replay Engine
// Reconstructs signal history and equity curve from the 10000 M1 candles loaded on startup.
// Simulates simplified signal decisions on historical windows and records TP/SL outcomes
// so that quantitativeMetrics has a populated signal history from the start.

import { type SignalRecord, signalHistory } from "./signalGenerator";
import { type HistoricalCandle } from "./binance";
import { logger } from "./logger";

const PIP = 0.0001;

// Minimal feature extraction for replay (avoids circular deps with full engine stack)
function simpleDirection(
  closes: number[],
  idx: number
): "long" | "short" | null {
  if (idx < 20) return null;
  const slice = closes.slice(idx - 20, idx);
  const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
  const recent = closes.slice(idx - 5, idx);
  const recentMean = recent.reduce((a, b) => a + b, 0) / recent.length;

  // Simple: recent mean vs rolling mean + momentum
  const prev5 = closes.slice(idx - 10, idx - 5).reduce((a, b) => a + b, 0) / 5;
  const momentum = recentMean - prev5;
  const std = Math.sqrt(slice.reduce((a, b) => a + (b - mean) ** 2, 0) / slice.length);

  // Only signal when there's at least 1 std move
  if (Math.abs(momentum) < std * 0.3) return null;
  return momentum > 0 ? "long" : "short";
}

function computeATRPips(candles: HistoricalCandle[], idx: number, period = 14): number {
  if (idx < period + 1) return 10;
  let atr = 0;
  for (let i = idx - period; i < idx; i++) {
    const curr = candles[i];
    const prev = candles[i - 1];
    if (!curr || !prev) continue;
    const tr = Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prev.close),
      Math.abs(curr.low - prev.close)
    );
    atr += tr;
  }
  return Math.max(3, (atr / period) / PIP);
}

function generateReplayId(i: number): string {
  return `replay_${i.toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
}

export interface ReplayStats {
  totalReplayed: number;
  tpHits: number;
  slHits: number;
  winRate: number;
  avgScore: number;
}

export function runHistoricalReplay(candles: HistoricalCandle[]): ReplayStats {
  if (candles.length < 100) {
    logger.warn({ count: candles.length }, "Not enough candles for historical replay");
    return { totalReplayed: 0, tpHits: 0, slHits: 0, winRate: 0, avgScore: 0 };
  }

  const closes = candles.map((c) => c.close);
  let replayed = 0;
  let tpCount = 0;
  let slCount = 0;
  let lastSignalIdx = -1;
  const MIN_BARS_BETWEEN = 30; // at least 30 bars between replayed signals
  const MAX_REPLAY = 150;      // cap to avoid flooding signal history
  const STEP = Math.max(1, Math.floor(candles.length / MAX_REPLAY));

  for (let i = 20; i < candles.length - 50 && replayed < MAX_REPLAY; i += STEP) {
    if (i - lastSignalIdx < MIN_BARS_BETWEEN) continue;

    const dir = simpleDirection(closes, i);
    if (!dir) continue;

    const entry = candles[i].close;
    const atrPips = computeATRPips(candles, i);
    const tpPips = Math.max(5, Math.min(30, atrPips * 1.8));
    const slPips = Math.max(3, Math.min(20, atrPips * 1.1));
    const tpPrice = dir === "long" ? entry + tpPips * PIP : entry - tpPips * PIP;
    const slPrice = dir === "long" ? entry - slPips * PIP : entry + slPips * PIP;
    const expiryBars = 60;
    const expiresAt = candles[Math.min(i + expiryBars, candles.length - 1)].timestamp;

    // Check outcome within the next `expiryBars` candles
    let outcome: "tp_hit" | "sl_hit" | "expired" = "expired";
    for (let j = i + 1; j < Math.min(i + expiryBars + 1, candles.length); j++) {
      const bar = candles[j];
      if (dir === "long") {
        if (bar.high >= tpPrice) { outcome = "tp_hit"; tpCount++; break; }
        if (bar.low <= slPrice) { outcome = "sl_hit"; slCount++; break; }
      } else {
        if (bar.low <= tpPrice) { outcome = "tp_hit"; tpCount++; break; }
        if (bar.high >= slPrice) { outcome = "sl_hit"; slCount++; break; }
      }
    }

    const score = Math.round(50 + (outcome === "tp_hit" ? 20 : outcome === "sl_hit" ? -15 : 0));

    const record: SignalRecord = {
      id: generateReplayId(i),
      direction: dir,
      score,
      entry1: entry,
      takeProfit: tpPrice,
      stopLoss: slPrice,
      regime: "REPLAY",
      timestamp: candles[i].timestamp,
      expiresAt,
      timeframe: "composite",
      outcome,
    };

    signalHistory.push(record);
    replayed++;
    lastSignalIdx = i;
  }

  // Sort by timestamp (oldest first for correct equity curve)
  signalHistory.sort((a, b) => a.timestamp - b.timestamp);
  if (signalHistory.length > 200) signalHistory.splice(0, signalHistory.length - 200);

  const resolved = replayed > 0 ? tpCount + slCount : 0;
  const winRate = resolved > 0 ? tpCount / resolved : 0;
  const avgScore =
    signalHistory.filter((s) => s.regime === "REPLAY").reduce((a, s) => a + s.score, 0) /
    Math.max(1, replayed);

  logger.info(
    { replayed, tpCount, slCount, winRate: (winRate * 100).toFixed(1) + "%" },
    "Historical replay complete"
  );

  return { totalReplayed: replayed, tpHits: tpCount, slHits: slCount, winRate, avgScore };
}
