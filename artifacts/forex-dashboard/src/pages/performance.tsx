import {
  useGetPerformanceMetrics,
  useGetExpertRankings,
  useGetRegimePerformance,
} from "@workspace/api-client-react";
import {
  getGetPerformanceMetricsQueryKey,
  getGetExpertRankingsQueryKey,
  getGetRegimePerformanceQueryKey,
} from "@workspace/api-client-react";
import { Target, Trophy, BarChart2, ShieldAlert } from "lucide-react";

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

function CoreMetricsPanel() {
  const { data } = useGetPerformanceMetrics({
    query: { refetchInterval: 30000, queryKey: getGetPerformanceMetricsQueryKey() },
  });

  if (!data) return <div className="h-48 animate-pulse bg-muted rounded-xl mx-3" />;

  return (
    <Card title="Métricas Core" icon={Target}>
      <div className="grid grid-cols-2 gap-2 mb-3">
        <div className="rounded border border-border bg-muted/20 p-3 text-center">
          <div className="text-[9px] text-muted-foreground uppercase mb-0.5">Sharpe Ratio</div>
          <div className="font-mono text-xl font-bold text-primary">{data.sharpeRatio.toFixed(2)}</div>
        </div>
        <div className="rounded border border-border bg-muted/20 p-3 text-center">
          <div className="text-[9px] text-muted-foreground uppercase mb-0.5">Sortino Ratio</div>
          <div className="font-mono text-xl font-bold text-primary">{data.sortinoRatio.toFixed(2)}</div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded border border-border bg-muted/20 p-2">
          <div className="text-[9px] text-muted-foreground uppercase">Win Rate</div>
          <div className="font-mono text-xs font-bold text-foreground">{fmtPct(data.winRate)}</div>
        </div>
        <div className="rounded border border-border bg-muted/20 p-2">
          <div className="text-[9px] text-muted-foreground uppercase">Profit Factor</div>
          <div className="font-mono text-xs font-bold text-foreground">{data.profitFactor.toFixed(2)}</div>
        </div>
        <div className="rounded border border-border bg-muted/20 p-2">
          <div className="text-[9px] text-muted-foreground uppercase">Max Drawdown</div>
          <div className="font-mono text-xs font-bold text-destructive">{fmtPct(data.maxDrawdown)}</div>
        </div>
      </div>

      <div className="mt-4 border-t border-border pt-3">
        <div className="text-[10px] text-muted-foreground uppercase mb-2">Performance por Direção</div>
        <div className="flex justify-between items-center">
          <div className="flex flex-col">
            <span className="text-[9px] text-primary font-bold">COMPRA</span>
            <span className="font-mono text-xs">{fmtPct(data.byDirection.long.winRate)}</span>
          </div>
          <div className="flex flex-col text-right">
            <span className="text-[9px] text-destructive font-bold">VENDA</span>
            <span className="font-mono text-xs">{fmtPct(data.byDirection.short.winRate)}</span>
          </div>
        </div>
      </div>
    </Card>
  );
}

function ExpertRankingsPanel() {
  const { data } = useGetExpertRankings({
    query: { refetchInterval: 30000, queryKey: getGetExpertRankingsQueryKey() },
  });

  if (!data) return <div className="h-48 animate-pulse bg-muted rounded-xl mx-3" />;

  return (
    <Card title="Ranking de Experts" icon={Trophy}>
      <div className="space-y-2">
        {data.rankings.map((r, i) => (
          <div key={r.expertId} className="flex flex-col gap-1 border-b border-border/50 pb-2 last:border-0 last:pb-0">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-muted-foreground w-3">{i + 1}.</span>
                <span className="text-xs font-semibold text-foreground">{r.expertName}</span>
              </div>
              <span className="text-[10px] font-mono text-primary font-bold">{fmtPct(r.accuracy)}</span>
            </div>
            <div className="flex items-center justify-between text-[9px] text-muted-foreground pl-5">
              <span>Melhor em: <span className="text-foreground uppercase">{r.bestRegime}</span></span>
              <span>Peso Atual: <span className="font-mono text-foreground">{r.currentWeight.toFixed(2)}</span></span>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

function RegimePerformancePanel() {
  const { data } = useGetRegimePerformance({
    query: { refetchInterval: 30000, queryKey: getGetRegimePerformanceQueryKey() },
  });

  if (!data) return <div className="h-48 animate-pulse bg-muted rounded-xl mx-3" />;

  return (
    <Card title="Performance por Regime" icon={BarChart2}>
      <div className="space-y-3">
        {data.regimes.map((r) => (
          <div key={r.regime} className="rounded border border-border bg-muted/10 p-2">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-bold uppercase text-foreground">{r.regime.replace(/_/g, " ")}</span>
              <span className={`text-[10px] font-mono font-bold ${r.avgReturn >= 0 ? "text-primary" : "text-destructive"}`}>
                {r.avgReturn >= 0 ? "+" : ""}{r.avgReturn.toFixed(1)} pips
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1 text-center">
              <div>
                <div className="text-[8px] text-muted-foreground">Win Rate</div>
                <div className="font-mono text-[10px]">{fmtPct(r.winRate)}</div>
              </div>
              <div>
                <div className="text-[8px] text-muted-foreground">Sinais</div>
                <div className="font-mono text-[10px]">{r.totalSignals}</div>
              </div>
              <div>
                <div className="text-[8px] text-muted-foreground">Score Méd.</div>
                <div className="font-mono text-[10px]">{r.avgScore.toFixed(0)}</div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

export default function Performance() {
  return (
    <div className="flex flex-col gap-3 py-3">
      <div className="px-4">
        <h1 className="text-lg font-semibold text-foreground">Desempenho Geral</h1>
        <p className="text-[10px] text-muted-foreground">Métricas históricas e análise de eficiência</p>
      </div>

      <CoreMetricsPanel />
      <ExpertRankingsPanel />
      <RegimePerformancePanel />
    </div>
  );
}
