import { Router, type IRouter } from "express";
import { computeVolatilityAnalysis, computeFeatureVector, computeBayesian } from "../lib/analysisEngine";
import { computeAdaptiveRegime } from "../lib/marketRegimeEngine";
import { computeHurst } from "../lib/hurst";
import { runMonteCarlo } from "../lib/montecarlo";
import { getLogReturns, getLatestPrice } from "../lib/priceBuffer";
import { computeMarketTrend } from "../lib/marketTrendEngine";
import {
  GetVolatilityResponse,
  GetHurstExponentResponse,
  GetMonteCarloQueryParams,
  GetMonteCarloResponse,
  GetFeaturesResponse,
  GetBayesianUpdateResponse,
} from "@workspace/api-zod";
import { computeFeatureVector as cfv } from "../lib/analysisEngine";

const router: IRouter = Router();

router.get("/analysis/volatility", (_req, res): void => {
  const vol = computeVolatilityAnalysis();
  const response = GetVolatilityResponse.parse(vol);
  res.json(response);
});

router.get("/analysis/hurst", (_req, res): void => {
  const { returns } = getLogReturns();
  const hurst = computeHurst(returns);
  const response = GetHurstExponentResponse.parse({ ...hurst, timestamp: Date.now() });
  res.json(response);
});

router.get("/analysis/montecarlo", (req, res): void => {
  const parsed = GetMonteCarloQueryParams.safeParse(req.query);
  const params = parsed.success ? parsed.data : {};

  const tpPips = params.tp_pips ?? 15;
  const slPips = params.sl_pips ?? 10;
  const horizon = params.horizon ?? 20;
  const paths = params.paths ?? 500;

  const { returns } = getLogReturns();
  const priceData = getLatestPrice();
  const currentPrice = priceData?.price ?? 1.085;

  const result = runMonteCarlo(returns, currentPrice, {
    tpPips,
    slPips,
    horizon,
    paths,
  });

  const response = GetMonteCarloResponse.parse(result);
  res.json(response);
});

router.get("/analysis/market-trend", (_req, res): void => {
  res.json(computeMarketTrend());
});

router.get("/analysis/regime", (_req, res): void => {
  // Returns the 5-way adaptive regime — same classification used by the trading engine
  res.json(computeAdaptiveRegime());
});

router.get("/analysis/features", (_req, res): void => {
  const features = computeFeatureVector();
  const response = GetFeaturesResponse.parse(features);
  res.json(response);
});

router.get("/analysis/bayesian", (_req, res): void => {
  const features = cfv();
  const signalStrength = Math.min(1, Math.abs(features.zScore) / 2);
  const bayesian = computeBayesian(signalStrength);
  const response = GetBayesianUpdateResponse.parse(bayesian);
  res.json(response);
});

export default router;
