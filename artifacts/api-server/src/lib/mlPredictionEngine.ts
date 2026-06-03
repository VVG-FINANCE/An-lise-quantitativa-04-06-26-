import { getLogReturns } from "./priceBuffer";
import { rsi, rollingStd, mean } from "./statistics";
import { computeHurst } from "./hurst";

interface MLModel {
  weights: number[];
  bias: number;
  learningRate: number;
  trainingSamples: number;
  accuracy: number;
}

const model: MLModel = {
  weights: new Array(8).fill(0),
  bias: 0,
  learningRate: 0.01,
  trainingSamples: 0,
  accuracy: 0.5,
};

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, x))));
}

function buildFeatures(returns: number[]): number[] | null {
  if (returns.length < 20) return null;
  const mom5 = returns.slice(-5).reduce((a, b) => a + b, 0);
  const mom10 = returns.slice(-10).reduce((a, b) => a + b, 0);
  const rsiVal = rsi(returns, 14);
  const vol10 = rollingStd(returns, 10);
  const mu = mean(returns.slice(-20));
  const sigma = rollingStd(returns, 20);
  const zScore = sigma > 0 ? (returns[returns.length - 1] - mu) / sigma : 0;
  const hurstResult = computeHurst(returns);
  const H = hurstResult.hurstExponent;
  const volChange = returns.length >= 40
    ? rollingStd(returns, 10) / (rollingStd(returns.slice(-40, -10), 20) + 1e-9) - 1
    : 0;

  return [
    Math.tanh(mom5 / 0.001),
    Math.tanh(mom10 / 0.002),
    (rsiVal - 50) / 50,
    Math.tanh(vol10 / 0.001),
    Math.tanh(zScore / 2),
    (H - 0.5) * 4,
    Math.tanh(volChange),
    returns.length > 5 ? Math.sign(returns[returns.length - 2]) : 0,
  ];
}

export function resetModel(): void {
  model.weights = new Array(8).fill(0);
  model.bias = 0;
  model.trainingSamples = 0;
  model.accuracy = 0.5;
}

export function trainMLModel(returns: number[]): void {
  if (returns.length < 50) return;

  // Phase 11: Reset model weights before each full training run to avoid
  // accumulation of stale gradient updates across successive calls.
  resetModel();

  const LOOK_AHEAD = 10;
  // Temporal train/test split — first 75% for weight updates, last 25% held out
  const splitIndex = Math.floor(returns.length * 0.75);

  // Training phase: walk-forward on the training portion only
  for (let i = 20; i < splitIndex - LOOK_AHEAD - 5; i += 5) {
    const slice = returns.slice(0, i);
    const features = buildFeatures(slice);
    if (!features) continue;

    const fwdReturn = returns.slice(i, i + LOOK_AHEAD).reduce((a, b) => a + b, 0);
    const label = fwdReturn > 0 ? 1 : 0;

    const logit =
      features.reduce((s, f, j) => s + f * (model.weights[j] || 0), 0) + model.bias;
    const pred = sigmoid(logit);
    const err = pred - label;

    for (let j = 0; j < model.weights.length; j++) {
      model.weights[j] = (model.weights[j] || 0) - model.learningRate * err * (features[j] || 0);
    }
    model.bias -= model.learningRate * err;
    model.trainingSamples++;
  }

  // Validation phase: out-of-sample accuracy on the held-out 25%
  let correct = 0;
  let tested = 0;
  for (let i = splitIndex; i < returns.length - LOOK_AHEAD; i += 5) {
    const slice = returns.slice(0, i);
    const features = buildFeatures(slice);
    if (!features) continue;
    const fwdReturn = returns.slice(i, i + LOOK_AHEAD).reduce((a, b) => a + b, 0);
    const label = fwdReturn > 0 ? 1 : 0;
    const logit = features.reduce((s, f, j) => s + f * (model.weights[j] || 0), 0) + model.bias;
    const pred = sigmoid(logit) > 0.5 ? 1 : 0;
    if (pred === label) correct++;
    tested++;
  }
  if (tested > 0) model.accuracy = correct / tested;
}

export interface MLPredictionResult {
  direction: "long" | "short" | "neutral";
  probability: number;
  confidence: number;
  trainingSamples: number;
  modelAccuracy: number;
  featureImportance: Array<{ feature: string; importance: number }>;
}

const FEATURE_NAMES = [
  "Momentum 5",
  "Momentum 10",
  "RSI-50",
  "Volatility 10",
  "Z-Score",
  "Hurst Factor",
  "Vol Change",
  "Prev Bar Direction",
];

export function predictML(): MLPredictionResult {
  const { returns } = getLogReturns();
  const features = buildFeatures(returns);
  if (!features || model.trainingSamples < 10) {
    return {
      direction: "neutral",
      probability: 0.5,
      confidence: 0,
      trainingSamples: model.trainingSamples,
      modelAccuracy: model.accuracy,
      featureImportance: FEATURE_NAMES.map((name) => ({ feature: name, importance: 0 })),
    };
  }

  const logit = features.reduce((s, f, j) => s + f * (model.weights[j] || 0), 0) + model.bias;
  const probability = sigmoid(logit);
  const direction: "long" | "short" | "neutral" =
    probability > 0.6 ? "long" : probability < 0.4 ? "short" : "neutral";
  const confidence = Math.abs(probability - 0.5) * 2 * model.accuracy;

  const featureImportance = features.map((f, i) => ({
    feature: FEATURE_NAMES[i],
    importance: Math.abs(f * (model.weights[i] || 0)),
  })).sort((a, b) => b.importance - a.importance);

  return {
    direction,
    probability,
    confidence,
    trainingSamples: model.trainingSamples,
    modelAccuracy: model.accuracy,
    featureImportance,
  };
}

export function getModelAccuracy(): number {
  return model.accuracy;
}

export function getTrainingSamples(): number {
  return model.trainingSamples;
}

export { buildFeatures };
