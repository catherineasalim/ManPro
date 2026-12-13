import { Area, Brush, CartesianGrid, ComposedChart, Line, ReferenceLine, Tooltip as RechartsTooltip, XAxis, YAxis } from "recharts";
import { ChartContainer } from "../ui/chart";
import type { TelemetryPoint } from "../../types/api";
import { formatNumber } from "../../lib/utils";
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
const paletteTokens: Record<string, string> = { TP2: "--color-series-tp2", TP3: "--color-series-tp3", Oil_temperature: "--color-series-oil", Motor_current: "--color-series-motor", p_terkalibrasi: "--color-series-score", rul_hours: "--color-series-tp3", threshold: "--color-series-threshold" };
export const palette = new Proxy({} as Record<string, string>, { get: (_, key: string) => token(paletteTokens[key] ?? "--color-accent") });
const names: Record<string, string> = { TP2: "TP2", TP3: "TP3", Oil_temperature: "Suhu oli", Motor_current: "Arus motor", p_terkalibrasi: "Skor anomali", rul_hours: "RUL" };
const units: Record<string, string> = { TP2: "bar", TP3: "bar", Oil_temperature: "°C", Motor_current: "A", rul_hours: "jam" };

export function GradientDefs({ ids }: { ids: string[] }) {
  return <defs>{ids.map((id) => <linearGradient key={id} id={`grad-${id}`} x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stopColor={palette[id]} stopOpacity={0.28} />
    <stop offset="100%" stopColor={palette[id]} stopOpacity={0} />
  </linearGradient>)}</defs>;
}

export function TelemetryChart({ data, signals, cursor, percent = false, unit = "", className = "telemetry-chart", threshold }: { data: TelemetryPoint[]; signals: string[]; cursor?: string | null; percent?: boolean; unit?: string; className?: string; threshold?: number }) {
  const chartData = data.map((point) => ({ timestamp: point.timestamp, ...point.values, probability: point.probability, threshold: point.threshold, rul_hours: point.rul_hours }));
  const keyOf = (signal: string) => signal === "p_terkalibrasi" ? "probability" : signal;
  return <ChartContainer className={className}>
    <ComposedChart data={chartData} margin={{ top: 12, right: 12, bottom: 4, left: -8 }}>
      <GradientDefs ids={signals} />
      <CartesianGrid stroke={chartTheme.grid} vertical={false} />
      <XAxis dataKey="timestamp" tickFormatter={(value: string) => new Date(value).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} tick={{ fill: chartTheme.tick, fontSize: 12 }} axisLine={{ stroke: chartTheme.axis }} tickLine={false} minTickGap={64} />
      <YAxis tick={{ fill: chartTheme.tick, fontSize: 12 }} axisLine={false} tickLine={false} width={48} domain={percent ? [0, 1] : ["auto", "auto"]} tickFormatter={(value: number) => percent ? `${Math.round(value * 100)}%` : formatNumber(value, 0)} />
      <RechartsTooltip contentStyle={chartTheme.tooltip} labelStyle={chartTheme.tooltipLabel} itemStyle={chartTheme.tooltipItem} cursor={{ stroke: chartTheme.axis, strokeDasharray: "3 3" }} labelFormatter={(label) => new Date(String(label)).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })} formatter={(value, name) => [percent ? `${formatNumber(Number(value) * 100, 1)}%` : `${formatNumber(Number(value), 2)} ${units[String(name)] ?? unit}`.trim(), names[String(name)] ?? (String(name) === "threshold" ? "Ambang" : String(name))]} />
      {threshold != null && <ReferenceLine y={threshold} stroke={chartTheme.axis} strokeDasharray="4 4" />}
      {signals.map((signal) => <Area key={signal} type="monotone" dataKey={keyOf(signal)} name={signal} stroke={palette[signal]} strokeWidth={2} fill={`url(#grad-${signal})`} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: token("--color-glass-strong") }} connectNulls={false} isAnimationActive={false} />)}
      {signals.includes("p_terkalibrasi") && <Line type="stepAfter" dataKey="threshold" name="threshold" stroke={palette.threshold} strokeWidth={1.5} strokeDasharray="6 4" dot={false} connectNulls isAnimationActive={false} />}
      {cursor && <ReferenceLine x={cursor} stroke={chartTheme.cursor} strokeDasharray="4 4" label={{ value: "sekarang", position: "insideTopRight", fill: chartTheme.cursor, fontSize: 11, fontWeight: 600 }} />}
      {chartData.length > 120 && <Brush dataKey="timestamp" height={24} stroke={chartTheme.axis} fill={token("--color-glass-soft")} travellerWidth={8} tickFormatter={() => ""} />}
    </ComposedChart>
  </ChartContainer>;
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
