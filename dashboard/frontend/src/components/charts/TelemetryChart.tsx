import { Area, Brush, CartesianGrid, ComposedChart, ReferenceArea, ReferenceLine, Tooltip as RechartsTooltip, XAxis, YAxis } from "recharts";
import { ChartContainer } from "../ui/chart";
import type { Status, TelemetryPoint } from "../../types/api";
import { formatNumber } from "../../lib/utils";
import { STATUS_LABEL } from "../../lib/status";
import { token } from "../../lib/tokens";

// Warna grafik dibaca dari token CSS saat dipakai (getter), bukan ditulis ulang di sini.
export const chartTheme = {
  get grid() { return token("--color-chart-grid"); },
  get axis() { return token("--color-chart-axis"); },
  get tick() { return token("--color-chart-tick"); },
  get label() { return token("--color-chart-label"); },
  get cursor() { return token("--color-accent"); },
  get cursorFill() { return token("--color-chart-cursor"); },
  get tooltip() {
    return { background: token("--color-glass-strong"), backdropFilter: "blur(16px)", border: `1px solid ${token("--color-glass-edge")}`, borderRadius: 14, color: token("--color-ink"), fontSize: 13, padding: "12px 12px", boxShadow: token("--shadow-lift") };
  },
  get tooltipLabel() { return { color: token("--color-muted"), marginBottom: 8, fontSize: 12, fontWeight: 600 }; },
  get tooltipItem() { return { color: token("--color-ink"), padding: 0 }; },
};
const paletteTokens: Record<string, string> = { TP2: "--color-series-tp2", TP3: "--color-series-tp3", Oil_temperature: "--color-series-oil", Motor_current: "--color-series-motor", p_terkalibrasi: "--color-series-score", score_ratio: "--color-series-score", rul_hours: "--color-series-tp3", threshold: "--color-series-threshold" };
export const palette = new Proxy({} as Record<string, string>, { get: (_, key: string) => token(paletteTokens[key] ?? "--color-accent") });
const names: Record<string, string> = { TP2: "TP2", TP3: "TP3", Oil_temperature: "Suhu oli", Motor_current: "Arus motor", p_terkalibrasi: "Skor anomali", score_ratio: "Skor dibanding ambang", rul_hours: "RUL" };
const units: Record<string, string> = { TP2: "bar", TP3: "bar", Oil_temperature: "°C", Motor_current: "A", rul_hours: "jam" };

export function GradientDefs({ ids }: { ids: string[] }) {
  return <defs>{ids.map((id) => <linearGradient key={id} id={`grad-${id}`} x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stopColor={palette[id]} stopOpacity={0.28} />
    <stop offset="100%" stopColor={palette[id]} stopOpacity={0} />
  </linearGradient>)}</defs>;
}

// Rentang waktu berurutan dengan status Perhatian atau Kritis, untuk arsiran di belakang garis.
export function statusSpans(data: TelemetryPoint[]) {
  const spans: { start: string; end: string; status: Status }[] = [];
  let open: { start: string; status: Status; index: number } | null = null;
  const close = (endIndex: number) => {
    if (!open) return;
    spans.push({ start: open.start, end: data[Math.min(endIndex + 1, data.length - 1)].timestamp, status: open.status });
    open = null;
  };
  data.forEach((point, index) => {
    const alert = point.status === "Kuning" || point.status === "Merah" ? point.status : null;
    if (open && alert !== open.status) close(index - 1);
    if (alert && !open) open = { start: point.timestamp, status: alert, index };
  });
  close(data.length - 1);
  return spans;
}

const shade: Record<string, string> = { Kuning: "--color-warn", Merah: "--color-bad" };

export function TelemetryChart({ data, signals, cursor, percent = false, unit = "", className = "telemetry-chart", normalRange, showStatus = true, cursorLabel = "sekarang" }: {
  cursorLabel?: string;
  data: TelemetryPoint[];
  signals: string[];
  cursor?: string | null;
  percent?: boolean;
  unit?: string;
  className?: string;
  normalRange?: { low: number; high: number } | null;
  showStatus?: boolean;
}) {
  const ratio = signals.includes("score_ratio");
  const chartData = data.map((point) => ({
    timestamp: point.timestamp, ...point.values, probability: point.probability, threshold: point.threshold, rul_hours: point.rul_hours,
    score_ratio: point.probability != null && point.threshold ? point.probability / point.threshold : null,
  }));
  const keyOf = (signal: string) => signal === "p_terkalibrasi" ? "probability" : signal;
  const spans = showStatus ? statusSpans(data) : [];
  const ratioMax = ratio ? Math.max(1.5, Math.ceil(Math.max(0, ...chartData.map((row) => row.score_ratio ?? 0)) * 2) / 2) : 0;
  const formatValue = (value: number, name: string) => {
    if (name === "score_ratio") return `${formatNumber(value, 2)}× ambang`;
    if (percent) return `${formatNumber(value * 100, 1)}%`;
    return `${formatNumber(value, 2)} ${units[name] ?? unit}`.trim();
  };
  return <ChartContainer className={className}>
    <ComposedChart data={chartData} margin={{ top: 12, right: 12, bottom: 4, left: -8 }}>
      <GradientDefs ids={signals} />
      <CartesianGrid stroke={chartTheme.grid} vertical={false} />
      {spans.map((span) => <ReferenceArea key={`${span.start}-${span.status}`} x1={span.start} x2={span.end} fill={token(shade[span.status])} fillOpacity={span.status === "Merah" ? 0.16 : 0.12} stroke="none" ifOverflow="hidden" />)}
      {normalRange && <ReferenceArea y1={normalRange.low} y2={normalRange.high} fill={token("--color-ok")} fillOpacity={0.08} stroke="none" ifOverflow="hidden" />}
      <XAxis dataKey="timestamp" tickFormatter={(value: string) => new Date(value).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} tick={{ fill: chartTheme.tick, fontSize: 12 }} axisLine={{ stroke: chartTheme.axis }} tickLine={false} minTickGap={64} />
      <YAxis tick={{ fill: chartTheme.tick, fontSize: 12 }} axisLine={false} tickLine={false} width={48}
        domain={ratio ? [0, ratioMax] : percent ? [0, 1] : ["auto", "auto"]}
        tickFormatter={(value: number) => ratio ? `${formatNumber(value, 1)}×` : percent ? `${Math.round(value * 100)}%` : formatNumber(value, 0)} />
      <RechartsTooltip contentStyle={chartTheme.tooltip} labelStyle={chartTheme.tooltipLabel} itemStyle={chartTheme.tooltipItem} cursor={{ stroke: chartTheme.axis, strokeDasharray: "3 3" }}
        labelFormatter={(label) => {
          const point = data.find((item) => item.timestamp === label);
          const when = new Date(String(label)).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
          return point && showStatus ? `${when}, ${STATUS_LABEL[point.status]}` : when;
        }}
        formatter={(value, name) => [formatValue(Number(value), String(name)), names[String(name)] ?? String(name)]} />
      {ratio && <ReferenceLine y={1} stroke={palette.threshold} strokeWidth={1.5} strokeDasharray="6 4" label={{ value: "ambang", position: "insideTopLeft", fill: token("--color-warn-ink"), fontSize: 11, fontWeight: 600 }} />}
      {signals.map((signal) => <Area key={signal} type="monotone" dataKey={keyOf(signal)} name={signal} stroke={palette[signal]} strokeWidth={2} fill={`url(#grad-${signal})`} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: token("--color-glass-strong") }} connectNulls={false} isAnimationActive={false} />)}
      {cursor && <ReferenceLine x={cursor} stroke={chartTheme.cursor} strokeDasharray="4 4" label={{ value: cursorLabel, position: "insideTopRight", fill: chartTheme.cursor, fontSize: 11, fontWeight: 600 }} />}
      {chartData.length > 120 && <Brush dataKey="timestamp" height={24} stroke={chartTheme.axis} fill={token("--color-glass-soft")} travellerWidth={8} tickFormatter={() => ""} />}
    </ComposedChart>
  </ChartContainer>;
}

// Keterangan arsiran status, dipasang di bawah grafik yang memakai arsiran.
export function StatusShadeLegend() {
  return <><span><i className="shade-swatch warn" />Arsiran: Perhatian</span><span><i className="shade-swatch bad" />Kritis</span></>;
}

// Grafik mini tanpa sumbu untuk kartu sensor. Nilai dirata-rata per kelompok waktu supaya siklus kompresor
// (naik-turun tiap beberapa menit) tidak menutupi tren.
export function Sparkline({ data, signal, buckets = 36 }: { data: TelemetryPoint[]; signal: string; buckets?: number }) {
  const size = Math.max(1, Math.ceil(data.length / buckets));
  const chartData = [];
  for (let i = 0; i < data.length; i += size) {
    const slice = data.slice(i, i + size).map((p) => p.values[signal]).filter((v): v is number => typeof v === "number");
    chartData.push({ timestamp: data[i].timestamp, value: slice.length ? slice.reduce((a, b) => a + b, 0) / slice.length : null });
  }
  return <ChartContainer className="sparkline">
    <ComposedChart data={chartData} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
      <GradientDefs ids={[signal]} />
      <YAxis hide domain={["dataMin", "dataMax"]} />
      <XAxis dataKey="timestamp" hide />
      <Area type="monotone" dataKey="value" stroke={palette[signal]} strokeWidth={2} fill={`url(#grad-${signal})`} dot={false} isAnimationActive={false} />
    </ComposedChart>
  </ChartContainer>;
}
