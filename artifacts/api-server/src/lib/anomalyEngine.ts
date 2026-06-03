import { getLogReturns, getCandles } from "./priceBuffer";
import { mean, std, rollingStd } from "./statistics";

export interface AnomalyResult {
  hasAnomaly: boolean;
  anomalyScore: number;
  zScoreAnomaly: boolean;
  volumeSpike: boolean;
  liquidityGap: boolean;
  recentZScore: number;
  anomalyDescription: string;
  reliabilityPenalty: number;
  timestamp: number;
}

export function detectAnomalies(): AnomalyResult {
  const { returns } = getLogReturns();
  const candles = getCandles();
  const now = Date.now();

  if (returns.length < 20) {
    return {
      hasAnomaly: false,
      anomalyScore: 0,
      zScoreAnomaly: false,
      volumeSpike: false,
      liquidityGap: false,
      recentZScore: 0,
      anomalyDescription: "Insufficient data",
      reliabilityPenalty: 1.0,
      timestamp: now,
    };
  }

  const window = Math.min(50, returns.length - 1);
  const recentReturns = returns.slice(-window);
  const mu = mean(recentReturns);
  const sigma = std(recentReturns);
  const lastReturn = returns[returns.length - 1];
  const zScore = sigma > 0 ? Math.abs((lastReturn - mu) / sigma) : 0;
  const zScoreAnomaly = zScore > 3.0;

  let volumeSpike = false;
  if (candles.length >= 20) {
    const recentCandles = candles.slice(-20);
    const volumes = recentCandles.map((c) => c.volume);
    const avgVol = volumes.slice(0, -1).reduce((a, b) => a + b, 0) / (volumes.length - 1);
    const lastVol = volumes[volumes.length - 1];
    volumeSpike = avgVol > 0 && lastVol > avgVol * 3;
  }

  let liquidityGap = false;
  if (candles.length >= 2) {
    const last = candles[candles.length - 1];
    const prev = candles[candles.length - 2];
    // 0.5 pip = 0.00005 for EUR/USD — meaningful M1 gap threshold
    const gapSize = Math.abs(last.open - prev.close) / prev.close;
    liquidityGap = gapSize > 0.00005;
  }

  const anomalyFlags = [zScoreAnomaly, volumeSpike, liquidityGap].filter(Boolean).length;
  const anomalyScore = Math.min(1, (zScore / 3) * 0.5 + (volumeSpike ? 0.3 : 0) + (liquidityGap ? 0.2 : 0));
  const hasAnomaly = anomalyScore > 0.3;

  const descriptions: string[] = [];
  if (zScoreAnomaly) descriptions.push(`Z-score=${zScore.toFixed(2)} (>${3}σ spike)`);
  if (volumeSpike) descriptions.push("Volume spike detected");
  if (liquidityGap) descriptions.push("Liquidity gap on candle open");
  if (descriptions.length === 0) descriptions.push("No anomaly detected");
  const anomalyDescription = descriptions.join("; ");

  const reliabilityPenalty = hasAnomaly
    ? Math.max(0.3, 1 - anomalyScore * 0.7)
    : 1.0;

  return {
    hasAnomaly,
    anomalyScore,
    zScoreAnomaly,
    volumeSpike,
    liquidityGap,
    recentZScore: zScore,
    anomalyDescription,
    reliabilityPenalty,
    timestamp: now,
  };
}
