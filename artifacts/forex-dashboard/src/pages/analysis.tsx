import {
  useGetAdaptiveRegime,
  useGetExpertVotes,
  useGetConsensus,
  useGetBayesianUpdate,
  useGetHistoricalPatterns,
  useGetAnomalyDetection,
  useGetConfidenceBreakdown,
  useGetTradeQuality,
  useGetTrapDetection,
  useGetQuantMetrics,
  useGetSimulation,
  useGetMarketTrend,
} from "@workspace/api-client-react";
import {
  getGetAdaptiveRegimeQueryKey,
  getGetExpertVotesQueryKey,
  getGetConsensusQueryKey,
  getGetBayesianUpdateQueryKey,
  getGetHistoricalPatternsQueryKey,
  getGetAnomalyDetectionQueryKey,
  getGetConfidenceBreakdownQueryKey,
  getGetTradeQualityQueryKey,
  getGetTrapDetectionQueryKey,
  getGetQuantMetricsQueryKey,
  getGetSimulationQueryKey,
  getGetMarketTrendQueryKey,
} from "@workspace/api-client-react";
import { useState } from "react";
import { Slider } from "@/components/ui/slider";
import { Activity, ShieldAlert, Cpu, Network, Layers, BarChart2, CheckCircle2, AlertTriangle, XCircle, Search, TrendingUp, TrendingDown, Minus } from "lucide-react";

function fmt(n: number | undefined | null, digits = 4): string {
  if (n == null) return "-";
  return n.toFixed(digits);
}

function fmtPct(n: number | undefined | null): string {
  if (n == null) return "-%";
  return (n * 100).toFixed(1) + "%";
}

function Card({ title, icon: Icon, children }: { title: string; icon: any; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 mx-3">
      <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5 mb-3">
        <Icon className="w-4 h-4 text-primary" />
        {title}
      </h3>
      {children}
    </div>
  );
}

const TREND_CONFIG = {
  STRONG_BULLISH: { color: "text-emerald-400", bg: "bg-emerald-400/10 border-emerald-400/30", icon: TrendingUp },
  BULLISH:        { color: "text-primary",      bg: "bg-primary/10 border-primary/30",         icon: TrendingUp },
  NEUTRAL:        { color: "text-muted-foreground", bg: "bg-muted/20 border-border",            icon: Minus },
  BEARISH:        { color: "text-orange-400",   bg: "bg-orange-400/10 border-orange-400/30",   icon: TrendingDown },
  STRONG_BEARISH: { color: "text-destructive",  bg: "bg-destructive/10 border-destructive/30", icon: TrendingDown },
} as const;

function EmaBar({ label, value, refPrice }: { label: string; value: number; refPrice: number }) {
  const diffPips = ((refPrice - value) / 0.0001);
  const isAbove = refPrice > value;
  return (
    <div className="flex items-center justify-between text-[10px]">
      <span className="text-muted-foreground w-10">EMA{label}</span>
      <span className="font-mono text-foreground w-16 text-right">{value.toFixed(5)}</span>
      <span className={`font-mono w-16 text-right ${isAbove ? "text-primary" : "text-destructive"}`}>
        {isAbove ? "+" : ""}{diffPips.toFixed(1)}p
      </span>
    </div>
  );
}

function MarketTrendPanel() {
  const { data } = useGetMarketTrend({
    query: { refetchInterval: 15000, queryKey: getGetMarketTrendQueryKey() },
  });

  if (!data) return <div className="h-48 animate-pulse bg-muted rounded-lg mx-3" />;

  const cfg = TREND_CONFIG[data.trend];
  const TrendIcon = cfg.icon;
  const scoreAbs = Math.abs(data.trendScore);
  const scoreColor = data.trendScore > 0 ? "bg-primary" : data.trendScore < 0 ? "bg-destructive" : "bg-muted-foreground";

  return (
    <Card title="Tendência de Mercado (EMA 9/21/50/200)" icon={TrendingUp}>
      {/* Trend badge */}
      <div className={`flex items-center gap-2 rounded border px-3 py-2 mb-3 ${cfg.bg}`}>
        <TrendIcon className={`w-4 h-4 ${cfg.color}`} />
        <span className={`text-xs font-bold uppercase ${cfg.color}`}>{data.trend.replace(/_/g, " ")}</span>
        <span className="ml-auto font-mono text-xs text-muted-foreground">{data.description}</span>
      </div>

      {/* Score bar */}
      <div className="mb-3">
        <div className="flex justify-between text-[9px] text-muted-foreground mb-1">
          <span>Score de Tendência</span>
          <span className={`font-mono font-bold ${cfg.color}`}>{data.trendScore > 0 ? "+" : ""}{data.trendScore}</span>
        </div>
        <div className="relative h-2 bg-muted rounded-full overflow-hidden">
          {/* centre line */}
          <div className="absolute top-0 left-1/2 w-px h-full bg-border/60" />
          <div
            className={`absolute top-0 h-full rounded-full transition-all ${scoreColor}`}
            style={{
              width: `${scoreAbs / 2}%`,
              left: data.trendScore >= 0 ? "50%" : `${50 - scoreAbs / 2}%`,
            }}
          />
        </div>
      </div>

      {/* EMA stack */}
      <div className="rounded border border-border bg-muted/10 p-2 space-y-1.5 mb-3">
        <EmaBar label="9"   value={data.ema9}   refPrice={data.ema9}   />
        <EmaBar label="21"  value={data.ema21}  refPrice={data.ema9}   />
        <EmaBar label="50"  value={data.ema50}  refPrice={data.ema9}   />
        <EmaBar label="200" value={data.ema200} refPrice={data.ema9}   />
      </div>

      {/* Quick stats */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded border border-border bg-muted/20 p-2 text-center">
          <div className="text-[9px] text-muted-foreground uppercase">Força</div>
          <div className="font-mono text-xs text-foreground">{(data.trendStrength * 100).toFixed(0)}%</div>
        </div>
        <div className="rounded border border-border bg-muted/20 p-2 text-center">
          <div className="text-[9px] text-muted-foreground uppercase">Mom 20</div>
          <div className={`font-mono text-xs font-bold ${data.momentum20 >= 0 ? "text-primary" : "text-destructive"}`}>
            {data.momentum20 >= 0 ? "+" : ""}{data.momentum20.toFixed(1)}p
          </div>
        </div>
        <div className="rounded border border-border bg-muted/20 p-2 text-center">
          <div className="text-[9px] text-muted-foreground uppercase">vs EMA200</div>
          <div className={`font-mono text-xs font-bold ${data.priceAboveEMA200 ? "text-primary" : "text-destructive"}`}>
            {data.priceAboveEMA200 ? "Acima" : "Abaixo"}
          </div>
        </div>
      </div>
    </Card>
  );
}

function AdaptiveRegimePanel() {
  const { data } = useGetAdaptiveRegime({
    query: { refetchInterval: 15000, queryKey: getGetAdaptiveRegimeQueryKey() },
  });

  if (!data) return <div className="h-32 animate-pulse bg-muted rounded-lg" />;

  return (
    <Card title="Regime Adaptativo" icon={Activity}>
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-bold text-primary uppercase">{data.regime.replace(/_/g, " ")}</span>
        <span className="font-mono text-sm font-bold">{fmtPct(data.confidence)}</span>
      </div>
      <div className="h-2 bg-muted rounded-full overflow-hidden mb-3">
        <div className="h-full bg-primary transition-all" style={{ width: `${data.confidence * 100}%` }} />
      </div>
      <p className="text-[10px] text-muted-foreground mb-3">{data.description}</p>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded bg-muted/20 border border-border p-2">
          <div className="text-[9px] text-muted-foreground uppercase">Hurst</div>
          <div className="font-mono text-xs text-foreground">{data.hurstExponent.toFixed(3)}</div>
        </div>
        <div className="rounded bg-muted/20 border border-border p-2">
          <div className="text-[9px] text-muted-foreground uppercase">Volatilidade</div>
          <div className="font-mono text-xs text-foreground">{fmtPct(data.volatilityPercentile)}</div>
        </div>
      </div>
    </Card>
  );
}

function ExpertVotesPanel() {
  const { data } = useGetExpertVotes({
    query: { refetchInterval: 10000, queryKey: getGetExpertVotesQueryKey() },
  });

  if (!data) return <div className="h-48 animate-pulse bg-muted rounded-lg" />;

  return (
    <Card title="Sistema de Experts" icon={Cpu}>
      <div className="space-y-2">
        {data.votes.map((v) => {
          const isLong = v.direction === "long";
          const isShort = v.direction === "short";
          const color = isLong ? "text-primary" : isShort ? "text-destructive" : "text-muted-foreground";
          return (
            <div key={v.expertId} className="flex flex-col gap-1 border-b border-border/50 pb-2 last:border-0 last:pb-0">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">{v.expertName}</span>
                <span className={`text-[10px] font-bold uppercase ${color}`}>{v.direction}</span>
              </div>
              <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                <span className="line-clamp-1 flex-1 mr-2">{v.evidence}</span>
                <span className="font-mono whitespace-nowrap">Peso: {v.weight.toFixed(2)}</span>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function ConsensusPanel() {
  const { data } = useGetConsensus({
    query: { refetchInterval: 10000, queryKey: getGetConsensusQueryKey() },
  });

  if (!data) return <div className="h-24 animate-pulse bg-muted rounded-lg" />;

  return (
    <Card title="Consenso" icon={Network}>
      <div className="flex justify-between items-center mb-3">
        <div className="text-xs text-muted-foreground">Força do Consenso</div>
        <div className="font-mono text-sm font-bold text-primary">{fmtPct(data.consensusStrength)}</div>
      </div>
      <div className="flex justify-between items-center mb-3">
        <div className="text-xs text-muted-foreground">Índice de Desacordo</div>
        <div className="font-mono text-sm font-bold text-chart-3">{fmtPct(data.disagreementIndex)}</div>
      </div>
      <div className="flex justify-between items-center">
        <div className="text-xs text-muted-foreground">Quórum Alcançado?</div>
        <div>
          {data.quorumReached ? <CheckCircle2 className="w-4 h-4 text-primary" /> : <XCircle className="w-4 h-4 text-destructive" />}
        </div>
      </div>
    </Card>
  );
}

function BayesianPanel() {
  const { data } = useGetBayesianUpdate({
    query: { refetchInterval: 10000, queryKey: getGetBayesianUpdateQueryKey() },
  });

  if (!data) return <div className="h-24 animate-pulse bg-muted rounded-lg" />;

  return (
    <Card title="Atualização Bayesiana" icon={BarChart2}>
      <div className="grid grid-cols-3 gap-2">
        <div className="text-center rounded border border-border bg-muted/20 p-2">
          <div className="text-[9px] text-muted-foreground uppercase">Prior</div>
          <div className="font-mono text-xs">{fmtPct(data.prior)}</div>
        </div>
        <div className="text-center rounded border border-border bg-muted/20 p-2">
          <div className="text-[9px] text-muted-foreground uppercase">Likelihood</div>
          <div className="font-mono text-xs text-chart-4">{fmtPct(data.likelihood)}</div>
        </div>
        <div className="text-center rounded border border-primary/30 bg-primary/10 p-2">
          <div className="text-[9px] text-primary uppercase font-bold">Posterior</div>
          <div className="font-mono text-xs text-primary font-bold">{fmtPct(data.posterior)}</div>
        </div>
      </div>
    </Card>
  );
}

function HistoricalPatternsPanel() {
  const { data } = useGetHistoricalPatterns({
    query: { refetchInterval: 15000, queryKey: getGetHistoricalPatternsQueryKey() },
  });

  if (!data) return <div className="h-32 animate-pulse bg-muted rounded-lg" />;

  return (
    <Card title="Padrões Históricos" icon={Search}>
      <div className="flex justify-between items-center mb-3 pb-2 border-b border-border/50">
        <span className="text-xs text-muted-foreground">Vies Histórico</span>
        <span className="text-xs font-bold text-foreground uppercase">{data.historicalEdge} ({fmtPct(data.patternConfidence)})</span>
      </div>
      <div className="space-y-1.5">
        {data.patterns.map((p, i) => (
          <div key={i} className="flex items-center justify-between text-[10px]">
            <span className="text-muted-foreground">Idx -{p.lookbackIndex}</span>
            <span className="font-mono text-muted-foreground">Sim: {fmtPct(p.similarity)}</span>
            <span className={`font-semibold uppercase ${p.outcome === 'up' ? 'text-primary' : p.outcome === 'down' ? 'text-destructive' : 'text-muted-foreground'}`}>{p.outcome}</span>
            <span className="font-mono">{fmtPct(p.returnNext20)}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}

function AnomalyPanel() {
  const { data } = useGetAnomalyDetection({
    query: { refetchInterval: 10000, queryKey: getGetAnomalyDetectionQueryKey() },
  });

  if (!data) return <div className="h-24 animate-pulse bg-muted rounded-lg" />;

  return (
    <Card title="Detecção de Anomalia" icon={ShieldAlert}>
      {data.hasAnomaly ? (
        <div className="rounded border border-destructive/30 bg-destructive/10 p-3 mb-3 text-destructive">
          <div className="flex items-center gap-2 mb-1">
            <AlertTriangle className="w-4 h-4" />
            <span className="text-xs font-bold uppercase">Anomalia Detectada</span>
          </div>
          <p className="text-[10px] opacity-90">{data.anomalyDescription}</p>
        </div>
      ) : (
        <div className="rounded border border-border bg-muted/20 p-3 mb-3 text-muted-foreground flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-primary" />
          <span className="text-xs">Nenhuma anomalia crítica</span>
        </div>
      )}
      <div className="flex justify-between text-[10px] text-muted-foreground">
        <span>Z-Score: <span className="font-mono text-foreground">{data.recentZScore.toFixed(2)}</span></span>
        <span>Score de Anomalia: <span className="font-mono text-foreground">{fmtPct(data.anomalyScore)}</span></span>
      </div>
    </Card>
  );
}

function QualityAndTrapPanel() {
  const { data: quality } = useGetTradeQuality({
    query: { refetchInterval: 10000, queryKey: getGetTradeQualityQueryKey() },
  });
  const { data: trap } = useGetTrapDetection({
    query: { refetchInterval: 10000, queryKey: getGetTrapDetectionQueryKey() },
  });

  if (!quality || !trap) return <div className="h-40 animate-pulse bg-muted rounded-lg" />;

  return (
    <Card title="Qualidade & Armadilhas" icon={Layers}>
      <div className="flex items-center justify-between mb-4">
        <div>
          <div className="text-[10px] text-muted-foreground uppercase">Qualidade do Trade</div>
          <div className="text-2xl font-bold text-primary font-mono">{quality.score} <span className="text-sm text-foreground">Grade {quality.grade}</span></div>
        </div>
      </div>
      
      {trap.trapDetected && (
        <div className="rounded border border-orange-500/30 bg-orange-500/10 p-2 mb-3">
          <div className="text-[10px] text-orange-500 font-bold uppercase mb-0.5">{trap.trapType.replace(/_/g, " ")}</div>
          <div className="text-[9px] text-orange-500/80">{trap.description}</div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <div className="text-[9px] border-t border-border pt-1">RR Score: <span className="font-mono text-foreground">{quality.rrScore.toFixed(1)}</span></div>
        <div className="text-[9px] border-t border-border pt-1">Regime Align: <span className="font-mono text-foreground">{quality.regimeAlignmentScore.toFixed(1)}</span></div>
      </div>
    </Card>
  );
}

function SimulatorPanel() {
  const [tp, setTp] = useState([15]);
  const [sl, setSl] = useState([10]);
  const [horizon, setHorizon] = useState([20]);

  const { data } = useGetSimulation(
    { tp_pips: tp[0], sl_pips: sl[0], horizon: horizon[0] },
    { query: { refetchInterval: 15000, queryKey: getGetSimulationQueryKey({ tp_pips: tp[0], sl_pips: sl[0], horizon: horizon[0] }) } }
  );

  return (
    <Card title="Simulador de Decisão" icon={Activity}>
      <div className="space-y-4 mb-4">
        <div>
          <div className="flex justify-between text-[10px] text-muted-foreground mb-2">
            <span>Take Profit (pips)</span>
            <span className="font-mono text-foreground">{tp[0]}</span>
          </div>
          <Slider value={tp} onValueChange={setTp} max={100} min={5} step={1} />
        </div>
        <div>
          <div className="flex justify-between text-[10px] text-muted-foreground mb-2">
            <span>Stop Loss (pips)</span>
            <span className="font-mono text-foreground">{sl[0]}</span>
          </div>
          <Slider value={sl} onValueChange={setSl} max={50} min={5} step={1} />
        </div>
        <div>
          <div className="flex justify-between text-[10px] text-muted-foreground mb-2">
            <span>Horizonte (candles)</span>
            <span className="font-mono text-foreground">{horizon[0]}</span>
          </div>
          <Slider value={horizon} onValueChange={setHorizon} max={100} min={5} step={5} />
        </div>
      </div>

      {data ? (
        <div className="rounded border border-border bg-muted/20 p-3">
          <div className="grid grid-cols-2 gap-2 mb-2">
            <div>
              <div className="text-[9px] text-muted-foreground uppercase">Prob. TP</div>
              <div className="text-sm font-mono text-primary font-bold">{fmtPct(data.probTakeProfit)}</div>
            </div>
            <div>
              <div className="text-[9px] text-muted-foreground uppercase">Prob. SL</div>
              <div className="text-sm font-mono text-destructive font-bold">{fmtPct(data.probStopLoss)}</div>
            </div>
            <div>
              <div className="text-[9px] text-muted-foreground uppercase">Retorno Esperado</div>
              <div className={`text-sm font-mono font-bold ${data.expectedReturn >= 0 ? "text-primary" : "text-destructive"}`}>
                {data.expectedReturn.toFixed(2)} pips
              </div>
            </div>
            <div>
              <div className="text-[9px] text-muted-foreground uppercase">Fração de Kelly</div>
              <div className="text-sm font-mono text-chart-4 font-bold">{fmtPct(data.kellyFraction)}</div>
            </div>
          </div>
          <div className="text-[10px] text-muted-foreground border-t border-border/50 pt-2">
            {data.recommendation}
          </div>
        </div>
      ) : (
        <div className="h-24 animate-pulse bg-muted rounded" />
      )}
    </Card>
  );
}

export default function Analysis() {
  return (
    <div className="flex flex-col gap-3 py-3">
      <div className="px-4">
        <h1 className="text-lg font-semibold text-foreground">Análise Profunda</h1>
        <p className="text-[10px] text-muted-foreground">Inspeção das 26 Camadas</p>
      </div>

      <MarketTrendPanel />
      <AdaptiveRegimePanel />
      <ExpertVotesPanel />
      <ConsensusPanel />
      <BayesianPanel />
      <HistoricalPatternsPanel />
      <AnomalyPanel />
      <QualityAndTrapPanel />
      <SimulatorPanel />
    </div>
  );
}
