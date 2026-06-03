import { getLogReturns } from "./priceBuffer";
import { mean, std, currentDrawdown as calcDrawdown } from "./statistics";
import { signalHistory } from "./signalGenerator";

export interface QuantMetrics {
  sharpeRatio: number;
  sortinoRatio: number;
  calmarRatio: number;
  maxDrawdown: number;
  maxDrawdownPct: number;
  winRate: number;
  profitFactor: number;
  avgWin: number;
  avgLoss: number;
  totalTrades: number;
  currentDrawdown: number;
  volatilityAnnualized: number;
  timestamp: number;
}

const PERIODS_PER_YEAR = 365 * 24 * 60;

function maxDrawdownFromEquity(equity: number[]): { max: number; pct: number } {
  if (equity.length === 0) return { max: 0, pct: 0 };
  let peak = equity[0];
  let maxDD = 0;
  for (const e of equity) {
    if (e > peak) peak = e;
    const dd = (peak - e) / peak;
    if (dd > maxDD) maxDD = dd;
  }
  return { max: maxDD, pct: maxDD * 100 };
}

// Phase 5: Build pip-based equity curve from closed trades.
// Returns per-trade pip returns (+ for TP hit, - for SL hit) and equity curve.
function buildPipEquityCurve(resolved: typeof signalHistory): { pipReturns: number[]; equity: number[] } {
  const pipReturns: number[] = [];
  for (const s of resolved) {
    if (s.outcome === "tp_hit") {
      const pips = s.direction === "long"
        ? (s.takeProfit - s.entry1) / 0.0001
        : (s.entry1 - s.takeProfit) / 0.0001;
      pipReturns.push(Math.abs(pips));
    } else if (s.outcome === "sl_hit") {
      const pips = s.direction === "long"
        ? (s.entry1 - s.stopLoss) / 0.0001
        : (s.stopLoss - s.entry1) / 0.0001;
      pipReturns.push(-Math.abs(pips));
    }
  }
  // Convert pip returns to equity curve (normalized, starting at 1000 pips)
  let equity = 1000;
  const equityCurve: number[] = [equity];
  for (const r of pipReturns) {
    equity += r;
    equityCurve.push(equity);
  }
  return { pipReturns, equity: equityCurve };
}

export function computeQuantMetrics(): QuantMetrics {
  const { returns } = getLogReturns();
  const now = Date.now();

  const ANNUAL_FACTOR = Math.sqrt(PERIODS_PER_YEAR);
  const riskFreeRate = 0;

  // Phase 5: Sharpe/Sortino/Calmar from pip-based equity curve of closed trades
  const resolved = signalHistory.filter((s) => s.outcome === "tp_hit" || s.outcome === "sl_hit");

  if (returns.length < 10) {
    return {
      sharpeRatio: 0,
      sortinoRatio: 0,
      calmarRatio: 0,
      maxDrawdown: 0,
      maxDrawdownPct: 0,
      winRate: 0,
      profitFactor: 0,
      avgWin: 0,
      avgLoss: 0,
      totalTrades: 0,
      currentDrawdown: 0,
      volatilityAnnualized: 0,
      timestamp: now,
    };
  }

  let sharpeRatio = 0;
  let sortinoRatio = 0;
  let calmarRatio = 0;
  let ddResult = { max: 0, pct: 0 };
  let currDD = 0;

  if (resolved.length >= 5) {
    // Use pip-based equity curve for ratio calculations
    const { pipReturns, equity: equityCurve } = buildPipEquityCurve(resolved);
    const mu = mean(pipReturns);
    const sigma = std(pipReturns);
    // Annualize assuming ~3 trades per day on average
    const tradesPerYear = 3 * 365;
    const annualFactor = Math.sqrt(tradesPerYear);
    sharpeRatio = sigma > 0 ? ((mu - riskFreeRate) / sigma) * annualFactor : 0;
    const downsideReturns = pipReturns.filter((r) => r < riskFreeRate);
    const downsideSigma = downsideReturns.length > 1 ? std(downsideReturns) : sigma;
    sortinoRatio = downsideSigma > 0 ? ((mu - riskFreeRate) / downsideSigma) * annualFactor : 0;
    ddResult = maxDrawdownFromEquity(equityCurve);
    const annualReturn = mu * tradesPerYear;
    calmarRatio = ddResult.max > 0 ? annualReturn / ddResult.max : 0;
    currDD = calcDrawdown(equityCurve);
  } else {
    // Fallback to candle log returns when not enough trades yet
    const mu = mean(returns);
    const sigma = std(returns);
    sharpeRatio = sigma > 0 ? ((mu - riskFreeRate) / sigma) * ANNUAL_FACTOR : 0;
    const downsideReturns = returns.filter((r) => r < riskFreeRate);
    const downsideSigma = downsideReturns.length > 1 ? std(downsideReturns) : sigma;
    sortinoRatio = downsideSigma > 0 ? ((mu - riskFreeRate) / downsideSigma) * ANNUAL_FACTOR : 0;
    const prices = returns.reduce((acc: number[], r) => {
      acc.push(acc[acc.length - 1] * Math.exp(r));
      return acc;
    }, [1.0]);
    ddResult = maxDrawdownFromEquity(prices);
    const annualReturn = mu * PERIODS_PER_YEAR;
    calmarRatio = ddResult.max > 0 ? annualReturn / ddResult.max : 0;
    currDD = calcDrawdown(prices);
  }

  // Volatility from candle returns
  const sigma = std(returns);

  const tpHits = resolved.filter((s) => s.outcome === "tp_hit");
  const slHits = resolved.filter((s) => s.outcome === "sl_hit");
  const winRate = resolved.length > 0 ? tpHits.length / resolved.length : 0;
  const avgWin = tpHits.length > 0
    ? tpHits.reduce((a, s) => {
        const pips = s.direction === "long"
          ? (s.takeProfit - s.entry1) / 0.0001
          : (s.entry1 - s.takeProfit) / 0.0001;
        return a + Math.abs(pips);
      }, 0) / tpHits.length
    : 0;
  const avgLoss = slHits.length > 0
    ? slHits.reduce((a, s) => {
        const pips = s.direction === "long"
          ? (s.entry1 - s.stopLoss) / 0.0001
          : (s.stopLoss - s.entry1) / 0.0001;
        return a + Math.abs(pips);
      }, 0) / slHits.length
    : 0;
  const grossProfit = tpHits.length * Math.abs(avgWin);
  const grossLoss = slHits.length * Math.abs(avgLoss);
  // Infinity when wins exist but no losses — mathematically correct (serializes to null in JSON).
  // 0 when no resolved trades at all.
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : tpHits.length > 0 ? Infinity : 0;

  return {
    sharpeRatio,
    sortinoRatio,
    calmarRatio,
    maxDrawdown: ddResult.max,
    maxDrawdownPct: ddResult.pct,
    winRate,
    profitFactor,
    avgWin,
    avgLoss,
    totalTrades: resolved.length,
    currentDrawdown: currDD,
    volatilityAnnualized: sigma * ANNUAL_FACTOR,
    timestamp: now,
  };
}

