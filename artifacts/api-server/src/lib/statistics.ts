export function mean(data: number[]): number {
  if (data.length === 0) return 0;
  return data.reduce((a, b) => a + b, 0) / data.length;
}

export function variance(data: number[], ddof = 1): number {
  if (data.length < 2) return 0;
  const m = mean(data);
  const sumSq = data.reduce((a, b) => a + (b - m) ** 2, 0);
  return sumSq / (data.length - ddof);
}

export function std(data: number[], ddof = 1): number {
  return Math.sqrt(variance(data, ddof));
}

export function skewness(data: number[]): number {
  if (data.length < 3) return 0;
  const m = mean(data);
  const s = std(data);
  if (s === 0) return 0;
  const n = data.length;
  const sum = data.reduce((a, b) => a + ((b - m) / s) ** 3, 0);
  return (n / ((n - 1) * (n - 2))) * sum;
}

export function kurtosis(data: number[]): number {
  if (data.length < 4) return 0;
  const m = mean(data);
  const s = std(data);
  if (s === 0) return 0;
  const n = data.length;
  const sum = data.reduce((a, b) => a + ((b - m) / s) ** 4, 0);
  const excessKurt =
    ((n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3))) * sum -
    (3 * (n - 1) ** 2) / ((n - 2) * (n - 3));
  return excessKurt;
}

export function percentile(data: number[], p: number): number {
  if (data.length === 0) return 0;
  const sorted = [...data].sort((a, b) => a - b);
  const idx = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(idx);
  const upper = Math.ceil(idx);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (idx - lower) * (sorted[upper] - sorted[lower]);
}

export function rollingStd(data: number[], window: number): number {
  if (data.length < window) {
    return std(data);
  }
  const slice = data.slice(-window);
  return std(slice);
}

export function rsi(returns: number[], period = 14): number {
  if (returns.length < period + 1) return 50;

  const slice = returns.slice(-period * 2);
  let gains = 0;
  let losses = 0;

  for (let i = 0; i < period; i++) {
    const r = slice[i] ?? 0;
    if (r > 0) gains += r;
    else losses += Math.abs(r);
  }

  let avgGain = gains / period;
  let avgLoss = losses / period;

  for (let i = period; i < slice.length; i++) {
    const r = slice[i] ?? 0;
    const gain = r > 0 ? r : 0;
    const loss = r < 0 ? Math.abs(r) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }

  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

export function drawdown(data: number[]): number {
  if (data.length === 0) return 0;
  let peak = data[0];
  let maxDD = 0;
  for (const v of data) {
    if (v > peak) peak = v;
    const dd = peak > 0 ? (peak - v) / peak : 0;
    if (dd > maxDD) maxDD = dd;
  }
  return maxDD;
}

export function currentDrawdown(data: number[]): number {
  if (data.length === 0) return 0;
  const peak = Math.max(...data);
  const current = data[data.length - 1];
  if (peak <= 0) return 0;
  return Math.max(0, (peak - current) / peak);
}

export function garchVariance(returns: number[], omega = 1e-6, alpha = 0.1, beta = 0.85): number {
  if (returns.length < 5) {
    return variance(returns);
  }

  let h = variance(returns.slice(0, Math.min(20, returns.length)));

  for (const r of returns) {
    h = omega + alpha * r ** 2 + beta * h;
  }

  return h;
}

export function annualizedVolatility(returns: number[], periodsPerYear = 365 * 24 * 60): number {
  if (returns.length < 2) return 0;
  return std(returns) * Math.sqrt(periodsPerYear);
}
