import {
  useGetCurrentPrice,
  useGetCandles,
  useGetSystemStatus,
  useGetAdaptiveSignal,
  useGetConsensus,
  useGetAdaptiveRegime,
} from "@workspace/api-client-react";
import {
  getGetCurrentPriceQueryKey,
  getGetCandlesQueryKey,
  getGetSystemStatusQueryKey,
  getGetAdaptiveSignalQueryKey,
  getGetConsensusQueryKey,
  getGetAdaptiveRegimeQueryKey,
} from "@workspace/api-client-react";
import { useState, useEffect } from "react";
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { ArrowUpRight, ArrowDownRight, Activity, TrendingUp, Minus, AlertTriangle, CheckCircle2 } from "lucide-react";

function fmt5(n: number | undefined | null): string {
  if (n == null) return "-.-----";
  return n.toFixed(5);
}

function fmtPct(n: number | undefined | null): string {
  if (n == null) return "-%";
  return (n * 100).toFixed(1) + "%";
}

function PriceTicker() {
  const [prevPrice, setPrevPrice] = useState<number | null>(null);
  const [flash, setFlash] = useState<"up" | "down" | null>(null);

  const { data: price } = useGetCurrentPrice({
    query: { refetchInterval: 5000, queryKey: getGetCurrentPriceQueryKey() },
  });

  useEffect(() => {
    if (price && prevPrice !== null && price.price !== prevPrice) {
      setFlash(price.price > prevPrice ? "up" : "down");
      setTimeout(() => setFlash(null), 600);
    }
    if (price) setPrevPrice(price.price);
  }, [price?.price]);

  const isUp = prevPrice === null || !price || price.price >= prevPrice;

  return (
    <div className="rounded-xl border border-border bg-card p-4 mx-3">
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="pulse-dot w-2 h-2" />
            <span className="text-xs text-primary font-semibold tracking-wide">AO VIVO</span>
          </div>
          <div
            className={`font-mono text-4xl font-bold tracking-tight transition-colors duration-300 ${
              flash === "up" ? "text-primary" : flash === "down" ? "text-destructive" : "text-foreground"
            }`}
          >
            {fmt5(price?.price)}
          </div>
          <div className="text-xs text-muted-foreground mt-0.5 font-mono">EUR / USD</div>
        </div>
        <div className="text-right">
          <div className={`text-2xl ${isUp ? "text-primary" : "text-destructive"}`}>
            {isUp ? <ArrowUpRight className="w-7 h-7" /> : <ArrowDownRight className="w-7 h-7" />}
          </div>
          {price && (
            <div className="text-[10px] text-muted-foreground font-mono mt-1">
              {new Date(price.timestamp).toLocaleTimeString("pt-BR", { hour12: false })}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-border/50">
        <div className="text-center">
          <div className="text-[9px] text-muted-foreground uppercase tracking-wider mb-0.5">Compra</div>
          <div className="font-mono text-sm font-semibold text-primary">{fmt5(price?.ask)}</div>
        </div>
        <div className="text-center border-x border-border/40">
          <div className="text-[9px] text-muted-foreground uppercase tracking-wider mb-0.5">Spread</div>
          <div className="font-mono text-sm text-muted-foreground">
            {price ? (price.spread * 10000).toFixed(1) : "-"} pip
          </div>
        </div>
        <div className="text-center">
          <div className="text-[9px] text-muted-foreground uppercase tracking-wider mb-0.5">Venda</div>
          <div className="font-mono text-sm font-semibold text-destructive">{fmt5(price?.bid)}</div>
        </div>
      </div>
    </div>
  );
}

function SystemReadiness() {
  const { data: status } = useGetSystemStatus({
    query: { refetchInterval: 10000, queryKey: getGetSystemStatusQueryKey() },
  });

  const warmPct = Math.round((status?.warmStartFactor ?? 0) * 100);

  return (
    <div className="rounded-xl border border-border bg-card p-4 mx-3">
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs font-semibold text-foreground">Status do Motor</span>
        <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
          status?.bootstrapped
            ? "text-primary border-primary/30 bg-primary/10"
            : "text-chart-3 border-chart-3/30 bg-chart-3/10"
        }`}>
          {status?.bootstrapped ? "PRONTO" : "INICIANDO"}
        </span>
      </div>

      <div>
        <div className="flex justify-between text-[10px] text-muted-foreground mb-1">
          <span>Aquecimento do Modelo ML</span>
          <span className={warmPct >= 80 ? "text-primary" : "text-chart-3"}>{warmPct}%</span>
        </div>
        <div className="h-2 bg-muted rounded-full overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{
              width: `${warmPct}%`,
              backgroundColor: warmPct >= 80 ? "hsl(158 100% 45%)" : warmPct >= 50 ? "hsl(45 96% 60%)" : "hsl(350 85% 55%)",
            }}
          />
        </div>
      </div>
    </div>
  );
}

function AdaptiveSignalPanel() {
  const { data: signal } = useGetAdaptiveSignal({
    query: { refetchInterval: 10000, queryKey: getGetAdaptiveSignalQueryKey() },
  });

  if (!signal) {
    return (
      <div className="rounded-xl border border-border bg-card p-4 mx-3 animate-pulse h-48" />
    );
  }

  const dc = {
    long: { label: "COMPRA", icon: ArrowUpRight, color: "text-primary", bg: "bg-primary/10 border-primary/30" },
    short: { label: "VENDA", icon: ArrowDownRight, color: "text-destructive", bg: "bg-destructive/10 border-destructive/30" },
    neutral: { label: "NEUTRO", icon: Minus, color: "text-muted-foreground", bg: "bg-muted/30 border-border" },
  }[signal.direction];

  const DirIcon = dc.icon;

  return (
    <div className="rounded-xl border border-border bg-card p-4 mx-3">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
          <Activity className="w-4 h-4 text-primary" />
          Sinal Adaptativo Final
        </h2>
      </div>

      <div className={`flex items-center justify-between rounded-xl border p-4 mb-4 ${dc.bg}`}>
        <div className="flex items-center gap-3">
          <DirIcon className={`w-8 h-8 ${dc.color}`} />
          <div>
            <span className={`inline-flex px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${dc.color} ${dc.bg}`}>
              {dc.label}
            </span>
            <div className="text-[10px] text-muted-foreground mt-1">
              {new Date(signal.timestamp).toLocaleTimeString("pt-BR", { hour12: false })}
            </div>
          </div>
        </div>
        <div className="text-right">
          <div className="font-mono text-4xl font-bold text-foreground">{Math.round(signal.finalScore)}</div>
          <div className="text-[10px] text-muted-foreground">Score / 100</div>
        </div>
      </div>

      <p className="text-xs text-muted-foreground mb-4 leading-relaxed bg-muted/20 p-3 rounded-lg border border-border">
        {signal.explanation}
      </p>

      <div className="grid grid-cols-3 gap-2 mb-4">
        <div className="rounded-lg border border-border bg-muted/30 p-2.5 text-center">
          <div className="text-[9px] text-muted-foreground uppercase mb-0.5">Entrada</div>
          <div className="font-mono text-xs font-semibold">{fmt5(signal.entry)}</div>
        </div>
        <div className="rounded-lg border border-primary/20 bg-primary/5 p-2.5 text-center">
          <div className="text-[9px] text-primary uppercase mb-0.5">Take Profit</div>
          <div className="font-mono text-xs font-semibold text-primary">{fmt5(signal.takeProfit)}</div>
        </div>
        <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-2.5 text-center">
          <div className="text-[9px] text-destructive uppercase mb-0.5">Stop Loss</div>
          <div className="font-mono text-xs font-semibold text-destructive">{fmt5(signal.stopLoss)}</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 text-[10px] mb-4">
        <div className="flex-1 bg-muted/20 border border-border rounded-md px-2 py-1 flex justify-between">
          <span className="text-muted-foreground">Risco/Retorno</span>
          <span className="font-mono font-semibold">{signal.riskRewardRatio.toFixed(2)}</span>
        </div>
        <div className="flex-1 bg-muted/20 border border-border rounded-md px-2 py-1 flex justify-between">
          <span className="text-muted-foreground">Confiança</span>
          <span className="font-mono font-semibold">{fmtPct(signal.confidence)}</span>
        </div>
      </div>

      {signal.keyFactors.length > 0 && (
        <div className="mb-3">
          <div className="text-[10px] text-muted-foreground uppercase tracking-widest mb-1.5">Fatores Chave</div>
          <ul className="space-y-1">
            {signal.keyFactors.map((factor, i) => (
              <li key={i} className="text-[10px] text-foreground flex items-start gap-1.5">
                <CheckCircle2 className="w-3 h-3 text-primary shrink-0 mt-0.5" />
                <span>{factor}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {signal.warnings.length > 0 && (
        <div>
          <div className="text-[10px] text-destructive uppercase tracking-widest mb-1.5">Avisos</div>
          <ul className="space-y-1">
            {signal.warnings.map((warn, i) => (
              <li key={i} className="text-[10px] text-destructive flex items-start gap-1.5">
                <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                <span>{warn}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function ContextPanel() {
  const { data: regime } = useGetAdaptiveRegime({
    query: { refetchInterval: 15000, queryKey: getGetAdaptiveRegimeQueryKey() },
  });
  
  const { data: consensus } = useGetConsensus({
    query: { refetchInterval: 15000, queryKey: getGetConsensusQueryKey() },
  });

  return (
    <div className="grid grid-cols-2 gap-3 mx-3">
      <div className="rounded-xl border border-border bg-card p-3">
        <div className="text-[9px] text-muted-foreground uppercase tracking-wider mb-1.5">Regime Adaptativo</div>
        {regime ? (
          <>
            <div className="text-xs font-bold text-foreground mb-1">{regime.regime.replace(/_/g, " ")}</div>
            <div className="h-1.5 bg-muted rounded-full overflow-hidden mb-1.5">
              <div className="h-full bg-primary" style={{ width: `${regime.confidence * 100}%` }} />
            </div>
            <div className="text-[9px] text-muted-foreground line-clamp-2 leading-tight">
              {regime.description}
            </div>
          </>
        ) : (
          <div className="h-10 animate-pulse bg-muted rounded" />
        )}
      </div>

      <div className="rounded-xl border border-border bg-card p-3">
        <div className="text-[9px] text-muted-foreground uppercase tracking-wider mb-1.5">Consenso Experts</div>
        {consensus ? (
          <>
            <div className={`text-xs font-bold mb-1 uppercase ${
              consensus.direction === "long" ? "text-primary" : consensus.direction === "short" ? "text-destructive" : "text-muted-foreground"
            }`}>
              {consensus.direction === "long" ? "ALTA" : consensus.direction === "short" ? "BAIXA" : "NEUTRO"}
            </div>
            <div className="h-1.5 bg-muted rounded-full overflow-hidden mb-1.5">
              <div className={`h-full ${consensus.direction === "long" ? "bg-primary" : consensus.direction === "short" ? "bg-destructive" : "bg-muted-foreground"}`} style={{ width: `${consensus.consensusStrength * 100}%` }} />
            </div>
            <div className="text-[9px] text-muted-foreground leading-tight flex justify-between">
              <span>Desacordo:</span>
              <span className="font-mono">{fmtPct(consensus.disagreementIndex)}</span>
            </div>
          </>
        ) : (
          <div className="h-10 animate-pulse bg-muted rounded" />
        )}
      </div>
    </div>
  );
}

export default function Dashboard() {
  return (
    <div className="flex flex-col gap-3 py-3">
      <PriceTicker />
      <SystemReadiness />
      <AdaptiveSignalPanel />
      <ContextPanel />
    </div>
  );
}
