export interface HurstResult {
  hurstExponent: number;
  regime: "trending" | "random_walk" | "mean_reverting";
  regimeStrength: number;
  confidence: number;
  sampleSize: number;
}

function rsAnalysis(data: number[], n: number): number {
  if (n < 4) return NaN;
  const slice = data.slice(-n);
  const m = slice.reduce((a, b) => a + b, 0) / n;
  const devs = slice.map((v) => v - m);

  let cumDev = 0;
  let maxCum = -Infinity;
  let minCum = Infinity;
  const cumDevs: number[] = [];
  for (const d of devs) {
    cumDev += d;
    cumDevs.push(cumDev);
    if (cumDev > maxCum) maxCum = cumDev;
    if (cumDev < minCum) minCum = cumDev;
  }

  const range = maxCum - minCum;
  const s = Math.sqrt(
    slice.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1)
  );

  if (s === 0) return NaN;
  return range / s;
}

export function computeHurst(logReturns: number[]): HurstResult {
  const n = logReturns.length;

  if (n < 20) {
    return {
      hurstExponent: 0.5,
      regime: "random_walk",
      regimeStrength: 0,
      confidence: 0,
      sampleSize: n,
    };
  }

  const minLag = 8;
  const maxLag = Math.floor(n / 2);
  const steps = 8;
  const lagStep = Math.max(1, Math.floor((maxLag - minLag) / steps));

  const logLags: number[] = [];
  const logRS: number[] = [];

  for (let lag = minLag; lag <= maxLag; lag += lagStep) {
    const rs = rsAnalysis(logReturns, lag);
    if (!isNaN(rs) && rs > 0) {
      logLags.push(Math.log(lag));
      logRS.push(Math.log(rs));
    }
  }

  if (logLags.length < 3) {
    return {
      hurstExponent: 0.5,
      regime: "random_walk",
      regimeStrength: 0,
      confidence: 0.1,
      sampleSize: n,
    };
  }

  const meanX = logLags.reduce((a, b) => a + b, 0) / logLags.length;
  const meanY = logRS.reduce((a, b) => a + b, 0) / logRS.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < logLags.length; i++) {
    num += (logLags[i] - meanX) * (logRS[i] - meanY);
    den += (logLags[i] - meanX) ** 2;
  }

  const hurst = den === 0 ? 0.5 : num / den;
  const clampedHurst = Math.max(0.01, Math.min(0.99, hurst));

  let regime: "trending" | "random_walk" | "mean_reverting";
  let regimeStrength: number;

  if (clampedHurst > 0.60) {
    regime = "trending";
    regimeStrength = Math.min(1, (clampedHurst - 0.60) / 0.40);
  } else if (clampedHurst < 0.45) {
    regime = "mean_reverting";
    regimeStrength = Math.min(1, (0.45 - clampedHurst) / 0.45);
  } else {
    // Neutral zone: 0.45–0.60 (random walk / indeterminate)
    regime = "random_walk";
    regimeStrength = 1 - Math.abs(clampedHurst - 0.5) / 0.075;
    regimeStrength = Math.max(0, Math.min(1, regimeStrength));
  }

  const confidence = Math.min(1, n / 200);

  return {
    hurstExponent: clampedHurst,
    regime,
    regimeStrength,
    confidence,
    sampleSize: n,
  };
}
