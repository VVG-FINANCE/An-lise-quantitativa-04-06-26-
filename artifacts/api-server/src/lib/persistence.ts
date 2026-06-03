import { promises as fs } from "fs";
import path from "path";
import { logger } from "./logger";

const DATA_DIR = path.join(process.cwd(), "data");

const FILES = {
  m1: path.join(DATA_DIR, "m1.json"),
  m5: path.join(DATA_DIR, "m5.json"),
  m15: path.join(DATA_DIR, "m15.json"),
  h1: path.join(DATA_DIR, "h1.json"),
  signals: path.join(DATA_DIR, "signals.json"),
};

async function ensureDataDir(): Promise<void> {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
  } catch {}
}

async function saveJson(filePath: string, data: unknown): Promise<void> {
  await ensureDataDir();
  try {
    await fs.writeFile(filePath, JSON.stringify(data), "utf8");
  } catch (err) {
    logger.warn({ err, filePath }, "Failed to persist data");
  }
}

async function loadJson<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export interface OhlcCandle {
  open: number;
  high: number;
  low: number;
  close: number;
  timestamp: number;
  volume: number;
}

export async function saveM1(candles: OhlcCandle[]): Promise<void> {
  await saveJson(FILES.m1, candles);
}

export async function loadM1(): Promise<OhlcCandle[] | null> {
  return loadJson<OhlcCandle[]>(FILES.m1);
}

export async function saveM5(candles: OhlcCandle[]): Promise<void> {
  await saveJson(FILES.m5, candles);
}

export async function loadM5(): Promise<OhlcCandle[] | null> {
  return loadJson<OhlcCandle[]>(FILES.m5);
}

export async function saveM15(candles: OhlcCandle[]): Promise<void> {
  await saveJson(FILES.m15, candles);
}

export async function loadM15(): Promise<OhlcCandle[] | null> {
  return loadJson<OhlcCandle[]>(FILES.m15);
}

export async function saveH1(candles: OhlcCandle[]): Promise<void> {
  await saveJson(FILES.h1, candles);
}

export async function loadH1(): Promise<OhlcCandle[] | null> {
  return loadJson<OhlcCandle[]>(FILES.h1);
}

export async function saveSignals(signals: unknown[]): Promise<void> {
  await saveJson(FILES.signals, signals);
}

export async function loadSignals<T>(): Promise<T[] | null> {
  return loadJson<T[]>(FILES.signals);
}
