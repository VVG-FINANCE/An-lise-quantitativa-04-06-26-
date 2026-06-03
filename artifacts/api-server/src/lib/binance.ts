import { logger } from "./logger";

const BINANCE_BASE_URL = "https://data-api.binance.vision";
const SYMBOL = "EURUSDT";
const BASE_SPREAD = 0.0001;   // 1 pip baseline (tight London/NY session)
const MAX_PER_REQUEST = 1000;

// Phase 13: Dynamic spread based on session, recent volatility and price history
function computeDynamicSpread(price: number): number {
  const now = new Date();
  const hourUTC = now.getUTCHours();

  // Session-based multiplier
  // London (07:00-17:00 UTC) and NY overlap (12:00-17:00 UTC): tightest spreads
  // Asian session (22:00-07:00 UTC): widest spreads
  let sessionMult: number;
  if (hourUTC >= 7 && hourUTC < 17) {
    sessionMult = 1.0;  // London / London-NY overlap
  } else if (hourUTC >= 17 && hourUTC < 22) {
    sessionMult = 1.5;  // NY close → Asia transition
  } else {
    sessionMult = 2.2;  // Asian session — wide spread
  }

  // Volatility proxy: use last-digit entropy of price as quick jitter estimate
  // (avoids import cycle — priceBuffer imports binance, so we can't import priceBuffer here)
  const priceFrac = price - Math.floor(price);
  const volatilityProxy = Math.min(1, Math.abs(priceFrac % 0.001) / 0.0003);
  const volatilityMult = 1 + volatilityProxy * 0.5;

  const dynamicSpread = BASE_SPREAD * sessionMult * volatilityMult;
  // Clamp: 0.5 pip minimum (tight institutional), 4 pips maximum (extreme stress)
  return Math.max(0.00005, Math.min(0.0004, dynamicSpread));
}

export interface RawPrice {
  price: number;
  timestamp: number;
}

export interface PriceWithSpread extends RawPrice {
  ask: number;
  bid: number;
  spread: number;
  symbol: string;
  source: string;
}

export interface HistoricalCandle {
  open: number;
  high: number;
  low: number;
  close: number;
  timestamp: number;
}

type KlineRow = [number, string, string, string, string, string, ...unknown[]];
type KlineResponse = KlineRow[] | { code: number; msg: string };

function parseKlines(data: KlineRow[]): HistoricalCandle[] {
  return data
    .map((row) => ({
      timestamp: row[0],
      open: parseFloat(row[1]),
      high: parseFloat(row[2]),
      low: parseFloat(row[3]),
      close: parseFloat(row[4]),
    }))
    .filter((c) => !isNaN(c.open) && !isNaN(c.close) && c.open > 0);
}

async function fetchKlinePage(endTime?: number): Promise<HistoricalCandle[]> {
  const params = new URLSearchParams({
    symbol: SYMBOL,
    interval: "1m",
    limit: String(MAX_PER_REQUEST),
  });
  if (endTime !== undefined) {
    params.set("endTime", String(endTime));
  }

  const url = `${BINANCE_BASE_URL}/api/v3/klines?${params.toString()}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });

  if (!response.ok) {
    throw new Error(`Binance HTTP error: ${response.status} ${response.statusText}`);
  }

  const data = (await response.json()) as KlineResponse;

  if (!Array.isArray(data)) {
    throw new Error(`Binance klines error: ${(data as { msg: string }).msg ?? "unknown"}`);
  }

  return parseKlines(data);
}

export async function fetchLivePrice(): Promise<PriceWithSpread> {
  const url = `${BINANCE_BASE_URL}/api/v3/ticker/price?symbol=${SYMBOL}`;

  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });

  if (!response.ok) {
    throw new Error(`Binance HTTP error: ${response.status} ${response.statusText}`);
  }

  const data = (await response.json()) as { symbol?: string; price?: string; code?: number; msg?: string };

  if (data.code !== undefined || !data.price) {
    throw new Error(`Binance API error: ${data.msg ?? "unknown error"}`);
  }

  const price = parseFloat(data.price);
  if (isNaN(price) || price <= 0) {
    throw new Error(`Invalid price from Binance: ${data.price}`);
  }

  logger.debug({ price }, "Fetched live price from Binance");

  const spread = computeDynamicSpread(price);

  return {
    price,
    ask: price + spread / 2,
    bid: price - spread / 2,
    spread,
    timestamp: Date.now(),
    symbol: "EUR/USD",
    source: "binance",
  };
}

export async function fetchHistoricalCandles(targetCount = 10000): Promise<HistoricalCandle[]> {
  logger.info({ targetCount, symbol: SYMBOL }, "Starting paginated historical candle fetch from Binance");

  const allCandles: HistoricalCandle[] = [];
  let endTime: number | undefined = undefined;
  const maxPages = Math.ceil(targetCount / MAX_PER_REQUEST);

  for (let page = 0; page < maxPages; page++) {
    const page_candles = await fetchKlinePage(endTime);

    if (page_candles.length === 0) {
      logger.info({ page }, "Binance returned empty page — stopping early");
      break;
    }

    allCandles.unshift(...page_candles);
    endTime = page_candles[0].timestamp - 1;

    logger.debug({ page: page + 1, fetched: page_candles.length, total: allCandles.length }, "Kline page fetched");

    if (allCandles.length >= targetCount) break;

    if (page < maxPages - 1) {
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  const deduped = Array.from(
    new Map(allCandles.map((c) => [c.timestamp, c])).values()
  ).sort((a, b) => a.timestamp - b.timestamp);

  logger.info({ count: deduped.length, targetCount }, "Historical M1 candles fetched from Binance (paginated)");
  return deduped;
}
