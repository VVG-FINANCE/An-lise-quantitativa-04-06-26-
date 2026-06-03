import type { HistoricalCandle } from "./binance";
import type { OhlcCandle } from "./persistence";
import { logger } from "./logger";

export type { OhlcCandle };

const MAX_M1 = 10000;
const MAX_M5 = 2000;
const MAX_M15 = 700;
const MAX_H1 = 200;

const WARM_START_DURATION_MS = 5 * 60 * 1000;

interface MultiTimeframeState {
  m1: OhlcCandle[];
  m5: OhlcCandle[];
  m15: OhlcCandle[];
  h1: OhlcCandle[];
  currentM1: Partial<OhlcCandle> | null;
  latestPrice: number | null;
  latestAsk: number | null;
  latestBid: number | null;
  bootstrapped: boolean;
  startTime: number;
  tickCount: number;
}

const state: MultiTimeframeState = {
  m1: [],
  m5: [],
  m15: [],
  h1: [],
  currentM1: null,
  latestPrice: null,
  latestAsk: null,
  latestBid: null,
  bootstrapped: false,
  startTime: Date.now(),
  tickCount: 0,
};

function minuteFloor(ts: number, minutes: number): number {
  const ms = minutes * 60 * 1000;
  return Math.floor(ts / ms) * ms;
}

function aggregateCandles(source: OhlcCandle[], groupMinutes: number): OhlcCandle[] {
  if (source.length === 0) return [];

  const groups = new Map<number, OhlcCandle[]>();
  for (const candle of source) {
    const key = minuteFloor(candle.timestamp, groupMinutes);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(candle);
  }

  const result: OhlcCandle[] = [];
  const sortedKeys = Array.from(groups.keys()).sort((a, b) => a - b);

  for (const key of sortedKeys) {
    const group = groups.get(key)!;
    const aggregated: OhlcCandle = {
      open: group[0].open,
      high: Math.max(...group.map((c) => c.high)),
      low: Math.min(...group.map((c) => c.low)),
      close: group[group.length - 1].close,
      timestamp: key,
      volume: group.reduce((sum, c) => sum + c.volume, 0),
    };
    result.push(aggregated);
  }

  return result;
}

function trimBuffer<T>(arr: T[], max: number): T[] {
  if (arr.length > max) return arr.slice(arr.length - max);
  return arr;
}

export function loadFromDisk(
  m1: OhlcCandle[],
  m5: OhlcCandle[],
  m15: OhlcCandle[],
  h1: OhlcCandle[]
): void {
  state.m1 = trimBuffer(m1, MAX_M1);
  state.m5 = trimBuffer(m5, MAX_M5);
  state.m15 = trimBuffer(m15, MAX_M15);
  state.h1 = trimBuffer(h1, MAX_H1);

  if (state.m1.length > 0) {
    const last = state.m1[state.m1.length - 1];
    state.latestPrice = last.close;
  }

  logger.info(
    { m1: state.m1.length, m5: state.m5.length, m15: state.m15.length, h1: state.h1.length },
    "Loaded state from disk"
  );
}

export function bootstrapFromHistorical(candles: HistoricalCandle[]): void {
  const m1Candles: OhlcCandle[] = candles.map((c) => ({
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    timestamp: c.timestamp,
    volume: 1,
  }));

  state.m1 = trimBuffer(m1Candles, MAX_M1);
  state.m5 = trimBuffer(aggregateCandles(state.m1, 5), MAX_M5);
  state.m15 = trimBuffer(aggregateCandles(state.m1, 15), MAX_M15);
  state.h1 = trimBuffer(aggregateCandles(state.m1, 60), MAX_H1);
  state.bootstrapped = true;

  if (state.m1.length > 0) {
    const last = state.m1[state.m1.length - 1];
    state.latestPrice = last.close;
  }

  logger.info(
    { m1: state.m1.length, m5: state.m5.length, m15: state.m15.length, h1: state.h1.length },
    "Multi-timeframe engine bootstrapped from historical data"
  );
}

export function addLiveTick(price: number, ask: number, bid: number, timestamp: number): void {
  state.latestPrice = price;
  state.latestAsk = ask;
  state.latestBid = bid;
  state.tickCount++;

  const candleTs = minuteFloor(timestamp, 1);

  if (!state.currentM1 || state.currentM1.timestamp !== candleTs) {
    if (
      state.currentM1 &&
      state.currentM1.open !== undefined &&
      state.currentM1.timestamp !== undefined
    ) {
      const completed = state.currentM1 as OhlcCandle;
      state.m1.push(completed);
      state.m1 = trimBuffer(state.m1, MAX_M1);

      updateHigherTimeframesForCandle(completed);
    }

    // If the last historical candle shares this minute, pop it so we don't
    // emit a duplicate from getM1Candles() (historical + live same timestamp).
    const lastHistorical = state.m1[state.m1.length - 1];
    if (lastHistorical && lastHistorical.timestamp === candleTs) {
      state.m1.pop();
    }

    state.currentM1 = {
      open: price,
      high: price,
      low: price,
      close: price,
      timestamp: candleTs,
      volume: 1,
    };
  } else {
    const c = state.currentM1;
    c.high = Math.max(c.high ?? price, price);
    c.low = Math.min(c.low ?? price, price);
    c.close = price;
    c.volume = (c.volume ?? 0) + 1;
  }
}

function updateHigherTimeframesForCandle(m1Candle: OhlcCandle): void {
  updateTimeframe(state.m5, m1Candle, 5, MAX_M5);
  updateTimeframe(state.m15, m1Candle, 15, MAX_M15);
  updateTimeframe(state.h1, m1Candle, 60, MAX_H1);
}

function updateTimeframe(
  arr: OhlcCandle[],
  m1Candle: OhlcCandle,
  groupMinutes: number,
  max: number
): void {
  const candleTs = minuteFloor(m1Candle.timestamp, groupMinutes);
  const last = arr[arr.length - 1];

  if (!last || last.timestamp !== candleTs) {
    arr.push({
      open: m1Candle.open,
      high: m1Candle.high,
      low: m1Candle.low,
      close: m1Candle.close,
      timestamp: candleTs,
      volume: m1Candle.volume,
    });
    if (arr.length > max) arr.shift();
  } else {
    last.high = Math.max(last.high, m1Candle.high);
    last.low = Math.min(last.low, m1Candle.low);
    last.close = m1Candle.close;
    last.volume += m1Candle.volume;
  }
}

export function getM1Candles(): OhlcCandle[] {
  const result = [...state.m1];
  if (state.currentM1?.open !== undefined) {
    result.push(state.currentM1 as OhlcCandle);
  }
  return result;
}

export function getM5Candles(): OhlcCandle[] {
  return [...state.m5];
}

export function getM15Candles(): OhlcCandle[] {
  return [...state.m15];
}

export function getH1Candles(): OhlcCandle[] {
  return [...state.h1];
}

export function getLatestPriceData(): { price: number; ask: number; bid: number } | null {
  if (state.latestPrice === null) return null;
  return {
    price: state.latestPrice,
    ask: state.latestAsk ?? state.latestPrice + 0.0001,
    bid: state.latestBid ?? state.latestPrice - 0.0001,
  };
}

export function getWarmStartFactor(): number {
  const elapsed = Date.now() - state.startTime;
  if (!state.bootstrapped) return 0.1;
  return Math.min(1.0, 0.2 + 0.8 * (elapsed / WARM_START_DURATION_MS));
}

export function getSystemStatus() {
  const m1Count = state.m1.length + (state.currentM1?.open !== undefined ? 1 : 0);
  return {
    bootstrapped: state.bootstrapped,
    m1Bars: m1Count,
    m5Bars: state.m5.length,
    m15Bars: state.m15.length,
    h1Bars: state.h1.length,
    tickCount: state.tickCount,
    scalperActive: m1Count >= 50,
    dayTraderActive: m1Count >= 100,
    swingTraderActive: state.m5.length >= 50,
    positionTraderActive: state.h1.length >= 20,
    warmStartFactor: getWarmStartFactor(),
    uptimeSeconds: Math.floor((Date.now() - state.startTime) / 1000),
    timestamp: Date.now(),
  };
}

export function candlesToLogReturns(candles: OhlcCandle[]): number[] {
  if (candles.length < 2) return [];
  const returns: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const r = Math.log(candles[i].close / candles[i - 1].close);
    if (isFinite(r)) returns.push(r);
  }
  return returns;
}

export function isBootstrapped(): boolean {
  return state.bootstrapped;
}
