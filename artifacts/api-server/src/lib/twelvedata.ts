import { logger } from "./logger";

const TWELVE_DATA_API_KEY = "b5291ab39a2b4a91927d63e375cccf6e";
const TWELVE_DATA_BASE_URL = "https://api.twelvedata.com";
const SYMBOL = "EUR/USD";
const SPREAD = 0.0002;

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

export async function fetchLivePrice(): Promise<PriceWithSpread> {
  const url = `${TWELVE_DATA_BASE_URL}/price?symbol=${encodeURIComponent(SYMBOL)}&apikey=${TWELVE_DATA_API_KEY}`;

  const response = await fetch(url, {
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    throw new Error(`Twelve Data HTTP error: ${response.status} ${response.statusText}`);
  }

  const data = (await response.json()) as { price?: string; code?: number; message?: string };

  if (data.code !== undefined || !data.price) {
    throw new Error(`Twelve Data API error: ${data.message ?? "unknown error"}`);
  }

  const price = parseFloat(data.price);
  if (isNaN(price) || price <= 0) {
    throw new Error(`Invalid price value from Twelve Data: ${data.price}`);
  }

  const timestamp = Date.now();
  logger.debug({ price, timestamp }, "Fetched live price from Twelve Data");

  return {
    price,
    ask: price + SPREAD / 2,
    bid: price - SPREAD / 2,
    spread: SPREAD,
    timestamp,
    symbol: SYMBOL,
    source: "twelvedata",
  };
}

export async function fetchHistoricalCandles(outputsize = 500): Promise<HistoricalCandle[]> {
  const url = `${TWELVE_DATA_BASE_URL}/time_series?symbol=${encodeURIComponent(SYMBOL)}&interval=1min&outputsize=${outputsize}&apikey=${TWELVE_DATA_API_KEY}`;

  logger.info({ url: url.replace(TWELVE_DATA_API_KEY, "***") }, "Fetching historical M1 candles from Twelve Data");

  const response = await fetch(url, {
    signal: AbortSignal.timeout(20000),
  });

  if (!response.ok) {
    throw new Error(`Twelve Data HTTP error: ${response.status} ${response.statusText}`);
  }

  const data = (await response.json()) as {
    values?: Array<{ datetime: string; open: string; high: string; low: string; close: string }>;
    code?: number;
    message?: string;
    status?: string;
  };

  if (data.code !== undefined || data.status === "error" || !data.values) {
    throw new Error(`Twelve Data API error: ${data.message ?? "unknown error"}`);
  }

  const candles: HistoricalCandle[] = data.values
    .map((v) => ({
      open: parseFloat(v.open),
      high: parseFloat(v.high),
      low: parseFloat(v.low),
      close: parseFloat(v.close),
      timestamp: new Date(v.datetime).getTime(),
    }))
    .filter((c) => !isNaN(c.open) && !isNaN(c.close) && c.open > 0)
    .reverse();

  logger.info({ count: candles.length }, "Historical M1 candles fetched successfully");
  return candles;
}
