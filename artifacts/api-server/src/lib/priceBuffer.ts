import { fetchLivePrice, fetchHistoricalCandles, type PriceWithSpread } from "./binance";
import {
  bootstrapFromHistorical,
  addLiveTick,
  getM1Candles,
  getLatestPriceData,
  candlesToLogReturns,
} from "./timeframeEngine";
import { updatePendingOutcomes } from "./signalGenerator";
import { trainMLModel } from "./mlPredictionEngine";
import { runHistoricalReplay } from "./historicalReplayEngine";
import { logger } from "./logger";

const FETCH_INTERVAL_MS = 3000;

let fetchInterval: ReturnType<typeof setInterval> | null = null;

export async function bootstrapPriceBuffer(): Promise<void> {
  try {
    logger.info("Fetching 10 000 fresh M1 candles from Binance...");
    const historicalCandles = await fetchHistoricalCandles(10000);
    bootstrapFromHistorical(historicalCandles);
    logger.info({ count: historicalCandles.length }, "Bootstrap complete — latest candles loaded");

    // Phase 3: Reconstruct signal history from historical candles before training ML
    const replayStats = runHistoricalReplay(historicalCandles);
    logger.info(replayStats, "Historical replay complete — signal history pre-populated");

    // Train ML model on historical returns
    const candles = getM1Candles();
    const returns = candlesToLogReturns(candles);
    if (returns.length > 50) {
      trainMLModel(returns);
      logger.info({ samples: returns.length }, "ML model trained on historical data");
    }
  } catch (err) {
    logger.warn({ err }, "Bootstrap failed — will accumulate data from live ticks");
    const { isBootstrapped } = await import("./timeframeEngine");
    if (!isBootstrapped()) {
      const { bootstrapFromHistorical: bfh } = await import("./timeframeEngine");
      bfh([]);
    }
  }
}

export function startPriceBuffer(): void {
  if (fetchInterval !== null) return;

  const tick = async () => {
    try {
      const priceData = await fetchLivePrice();
      addLiveTick(priceData.price, priceData.ask, priceData.bid, priceData.timestamp);
      updatePendingOutcomes(priceData.price);
      logger.debug({ price: priceData.price }, "Live tick processed");
    } catch (err) {
      logger.warn({ err }, "Failed to fetch price tick");
    }
  };

  void tick();
  fetchInterval = setInterval(() => void tick(), FETCH_INTERVAL_MS);
  logger.info({ intervalMs: FETCH_INTERVAL_MS }, "Live price polling started (Binance)");
}

export function getLatestPrice(): PriceWithSpread | null {
  const d = getLatestPriceData();
  if (!d) return null;
  return {
    price: d.price,
    ask: d.ask,
    bid: d.bid,
    spread: d.ask - d.bid,
    timestamp: Date.now(),
    symbol: "EUR/USD",
    source: "binance",
  };
}

export function getPrices() {
  const candles = getM1Candles();
  return candles.map((c) => ({ price: c.close, timestamp: c.timestamp }));
}

export function getCandles() {
  return getM1Candles();
}

export function getLogReturns(): { returns: number[]; timestamps: number[] } {
  const candles = getM1Candles();
  const returns = candlesToLogReturns(candles);
  const timestamps = candles.slice(1).map((c) => c.timestamp);
  return { returns, timestamps };
}
