import {
  useGetProfileSignals,
  useGetExpectancy,
  useGetSignalHistory,
  useGetSignalSummary,
  useGetAdaptiveSignal,
} from "@workspace/api-client-react";
import {
  getGetProfileSignalsQueryKey,
  getGetExpectancyQueryKey,
  getGetSignalHistoryQueryKey,
  getGetSignalSummaryQueryKey,
  getGetAdaptiveSignalQueryKey,
} from "@workspace/api-client-react";
import { Zap, BarChart2, TrendingUp, Layers, Activity, ArrowUpRight, ArrowDownRight, Minus, CheckCircle2 } from "lucide-react";

function fmt5(n: number | undefined | null): string {
  if (n == null) return "-.-----";
  return n.toFixed(5);
}

function fmtPct(n: number | undefined | null): string {
  if (n == null) return "-%";
  return (n * 100).toFixed(1) + "%";
}

function ExpectancyPanel() {
  const { data } = useGetExpectancy({
    query: { refetchInterval: 30000, queryKey: getGetExpectancyQueryKey() },
  });

  if (!data) return null;

  return (
    <div className="rounded-xl border border-border bg-card p-4 mx-3">
      <h3 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-1.5">
        <Activity className="w-4 h-4 text-primary" />
        Expectância Matemática
      </h3>
      <div className="grid grid-cols-2 gap-3 mb-3">
        <div className="rounded border border-border bg-muted/20 p-2 text-center">
          <div className="text-[9px] text-muted-foreground uppercase mb-0.5">Expectância / Trade</div>
          <div className={`font-mono text-lg font-bold ${data.expectancy >= 0 ? "text-primary" : "text-destructive"}`}>
            {data.expectancy.toFixed(2)} pips
          </div>
        </div>
        <div className="rounded border border-border bg-muted/20 p-2 text-center">
          <div className="text-[9px] text-muted-foreground uppercase mb-0.5">Fração de Kelly</div>
          <div className="font-mono text-lg font-bold text-chart-4">
            {fmtPct(data.kellyFraction)}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div className="text-[9px]">
          <span className="text-muted-foreground">Win Rate: </span>
          <span className="font-mono text-foreground font-semibold">{fmtPct(data.winRate)}</span>
        </div>
        <div className="text-[9px]">
          <span className="text-muted-foreground">Avg Win: </span>
          <span className="font-mono text-primary font-semibold">+{data.avgWinPips.toFixed(1)}</span>
        </div>
        <div className="text-[9px]">
          <span className="text-muted-foreground">Avg Loss: </span>
          <span className="font-mono text-destructive font-semibold">-{data.avgLossPips.toFixed(1)}</span>
        </div>
      </div>
    </div>
  );
}

function ProfileCard({ title, icon: Icon, signal, color }: { title: string, icon: any, signal: any, color: string }) {
  if (!signal) return <div className="h-32 animate-pulse bg-muted rounded-xl" />;

  const isLong = signal.direction === "long";
  const isShort = signal.direction === "short";
  const dc = isLong ? "text-primary bg-primary/10 border-primary/30" : isShort ? "text-destructive bg-destructive/10 border-destructive/30" : "text-muted-foreground bg-muted/30 border-border";
  
  return (
    <div className={`rounded-xl border bg-card p-3 ${!signal.isActive ? "opacity-50" : ""}`}>
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-1.5">
          <Icon className="w-4 h-4" style={{ color }} />
          <span className="text-xs font-bold text-foreground">{title}</span>
        </div>
        <span className={`inline-flex px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase ${dc}`}>
          {signal.direction}
        </span>
      </div>
      
      {!signal.isActive ? (
        <div className="text-[10px] text-muted-foreground text-center py-2 bg-muted/20 rounded">
          Aguardando warm-up ({signal.availableBars}/{signal.requiredBars} bars)
        </div>
      ) : (
        <>
          <div className="flex justify-between items-center mb-2">
            <span className="text-[10px] text-muted-foreground">Score: <span className="font-mono text-foreground">{signal.score}</span></span>
            <span className="text-[10px] text-muted-foreground">Conf: <span className="font-mono text-foreground">{fmtPct(signal.confidence)}</span></span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            <div className="rounded bg-muted/20 border border-border p-1 text-center">
              <div className="text-[8px] text-muted-foreground uppercase">Entrada</div>
              <div className="font-mono text-[9px] text-foreground">{fmt5(signal.entry)}</div>
            </div>
            <div className="rounded bg-primary/5 border border-primary/20 p-1 text-center">
              <div className="text-[8px] text-primary uppercase">TP</div>
              <div className="font-mono text-[9px] text-primary">{fmt5(signal.takeProfit)}</div>
            </div>
            <div className="rounded bg-destructive/5 border border-destructive/20 p-1 text-center">
              <div className="text-[8px] text-destructive uppercase">SL</div>
              <div className="font-mono text-[9px] text-destructive">{fmt5(signal.stopLoss)}</div>
            </div>
          </div>
          <div className="mt-2 text-[9px] text-muted-foreground line-clamp-1 border-t border-border/50 pt-1">
            {signal.explanation}
          </div>
        </>
      )}
    </div>
  );
}

function ProfilesPanel() {
  const { data } = useGetProfileSignals({
    query: { refetchInterval: 15000, queryKey: getGetProfileSignalsQueryKey() },
  });

  return (
    <div className="mx-3 space-y-2">
      <h3 className="text-sm font-semibold text-foreground px-1">Sinais por Perfil</h3>
      <div className="grid grid-cols-2 gap-2">
        <ProfileCard title="SCALPER" icon={Zap} signal={data?.scalper} color="hsl(200 80% 55%)" />
        <ProfileCard title="DAY" icon={BarChart2} signal={data?.day} color="hsl(45 96% 60%)" />
        <ProfileCard title="SWING" icon={TrendingUp} signal={data?.swing} color="hsl(158 100% 45%)" />
        <ProfileCard title="POSIÇÃO" icon={Layers} signal={data?.position} color="hsl(270 70% 65%)" />
      </div>
    </div>
  );
}

function SignalSummaryPanel() {
  const { data } = useGetSignalSummary({
    query: { refetchInterval: 15000, queryKey: getGetSignalSummaryQueryKey() },
  });

  if (!data) return null;

  return (
    <div className="rounded-xl border border-border bg-card p-4 mx-3">
      <h3 className="text-sm font-semibold text-foreground mb-3">Performance Geral</h3>
      <div className="grid grid-cols-4 gap-2">
        <div className="text-center">
          <div className="text-[9px] text-muted-foreground uppercase mb-0.5">Win Rate</div>
          <div className="font-mono text-sm font-bold text-primary">{fmtPct(data.winRate)}</div>
        </div>
        <div className="text-center border-l border-border">
          <div className="text-[9px] text-muted-foreground uppercase mb-0.5">TPs</div>
          <div className="font-mono text-sm font-bold text-primary">{data.tpHits}</div>
        </div>
        <div className="text-center border-l border-border">
          <div className="text-[9px] text-muted-foreground uppercase mb-0.5">SLs</div>
          <div className="font-mono text-sm font-bold text-destructive">{data.slHits}</div>
        </div>
        <div className="text-center border-l border-border">
          <div className="text-[9px] text-muted-foreground uppercase mb-0.5">Score Médio</div>
          <div className="font-mono text-sm font-bold text-foreground">{data.avgScore.toFixed(1)}</div>
        </div>
      </div>
    </div>
  );
}

function SignalHistory() {
  const { data } = useGetSignalHistory({
    query: { refetchInterval: 15000, queryKey: getGetSignalHistoryQueryKey() },
  });

  if (!data) return null;

  return (
    <div className="mx-3 space-y-2">
      <h3 className="text-sm font-semibold text-foreground px-1">Últimos Sinais</h3>
      {data.slice(0, 10).map((s) => {
        const isLong = s.direction === "long";
        const isShort = s.direction === "short";
        const bg = s.outcome === 'tp_hit' ? "border-primary/30" : s.outcome === 'sl_hit' ? "border-destructive/30" : "border-border";
        const outcomeColor = s.outcome === 'tp_hit' ? "text-primary" : s.outcome === 'sl_hit' ? "text-destructive" : "text-muted-foreground";

        return (
          <div key={s.id} className={`rounded-xl border bg-card p-3 ${bg}`}>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <span className={`inline-flex px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase ${isLong ? "text-primary border-primary/30" : isShort ? "text-destructive border-destructive/30" : "text-muted-foreground border-border"}`}>
                  {s.direction}
                </span>
                <span className="text-[9px] text-muted-foreground uppercase font-bold px-1.5 py-0.5 bg-muted/30 rounded border border-border">{s.timeframe}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold text-foreground">{s.score}</span>
                <span className={`text-[9px] font-bold uppercase ${outcomeColor}`}>{s.outcome.replace('_', ' ')}</span>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 text-[10px]">
              <div><span className="text-muted-foreground">IN </span><span className="font-mono text-foreground">{fmt5(s.entry1)}</span></div>
              <div><span className="text-primary">TP </span><span className="font-mono text-primary">{fmt5(s.takeProfit)}</span></div>
              <div><span className="text-destructive">SL </span><span className="font-mono text-destructive">{fmt5(s.stopLoss)}</span></div>
            </div>
          </div>
        );
      })}
    </div>
  );
}


export default function Signals() {
  return (
    <div className="flex flex-col gap-3 py-3">
      <div className="px-4">
        <h1 className="text-lg font-semibold text-foreground">Central de Sinais</h1>
        <p className="text-[10px] text-muted-foreground">Recomendações por horizonte de tempo</p>
      </div>

      <ExpectancyPanel />
      <ProfilesPanel />
      <SignalSummaryPanel />
      <SignalHistory />
    </div>
  );
}
