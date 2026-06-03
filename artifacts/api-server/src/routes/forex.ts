import { Router, type IRouter } from "express";
import { getLatestPrice, getCandles, getLogReturns } from "../lib/priceBuffer";
import { mean, std, skewness, kurtosis } from "../lib/statistics";
import {
  GetCurrentPriceResponse,
  GetCandlesResponse,
  GetLogReturnsResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/forex/price", async (_req, res): Promise<void> => {
  const priceData = getLatestPrice();
  if (!priceData) {
    res.status(503).json({ error: "Price data not yet available from Twelve Data" });
    return;
  }

  const response = GetCurrentPriceResponse.parse({
    price: priceData.price,
    ask: priceData.ask,
    bid: priceData.bid,
    spread: priceData.spread,
    timestamp: priceData.timestamp,
    symbol: priceData.symbol,
    source: priceData.source,
  });
  res.json(response);
});

router.get("/forex/candles", (_req, res): void => {
  const candles = getCandles();
  const response = GetCandlesResponse.parse(candles);
  res.json(response);
});

router.get("/forex/returns", (_req, res): void => {
  const { returns, timestamps } = getLogReturns();
  const response = GetLogReturnsResponse.parse({
    returns,
    timestamps,
    mean: mean(returns),
    std: std(returns),
    skewness: skewness(returns),
    kurtosis: kurtosis(returns),
    count: returns.length,
  });
  res.json(response);
});

export default router;
