import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { PageIntro } from "../../components/shared/PageIntro";
import { Panel } from "../../components/shared/Panel";
import { TelemetryChart } from "../../components/charts/TelemetryChart";
import { api } from "../../lib/api";
import { asIso, formatNumber, localInputValue } from "../../lib/utils";
import { useReplay } from "../../app/ReplayContext";
import type { TelemetryPoint } from "../../types/api";

const defaultSignals = ["TP2", "TP3", "Oil_temperature", "Motor_current"];
const signalNames: Record<string, string> = { TP2: "Tekanan intake (TP2)", TP3: "Tekanan discharge (TP3)", Oil_temperature: "Suhu oli", Motor_current: "Arus motor" };
const signalUnits: Record<string, string> = { TP2: "bar", TP3: "bar", Oil_temperature: "°C", Motor_current: "A" };

function defaultRange(cursor: string, earliest?: string) {
  // 6 jam sebelum posisi replay. Di awal data (kurang dari 6 jam tersedia), pakai 6 jam pertama.
  const window = 6 * 60 * 60_000;
  const minimum = earliest ? new Date(earliest).getTime() : Number.NEGATIVE_INFINITY;
  const end = new Date(Math.max(new Date(cursor).getTime(), minimum + window));
  const start = new Date(Math.max(end.getTime() - window, minimum));
  const startInput = localInputValue(start);
  const endInput = localInputValue(end);
  return { startInput, endInput, start: asIso(startInput), end: asIso(endInput) };
}

export function TelemetryPage() {
  const { cursor, metadata } = useReplay();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [applied, setApplied] = useState<{ start: string; end: string } | null>(null);
  const [points, setPoints] = useState<TelemetryPoint[]>([]);
  const [total, setTotal] = useState(0);
  const [downsampled, setDownsampled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Rentang mengikuti posisi replay sampai pengguna memilih rentang sendiri.
  const [manual, setManual] = useState(false);
  useEffect(() => {
    if (!cursor || manual) return;
    const range = defaultRange(cursor, metadata?.start);
    setFrom(range.startInput);
    setTo(range.endInput);
    setApplied({ start: range.start, end: range.end });
  }, [cursor, manual, metadata]);

  useEffect(() => {
    if (!applied) return;
    let alive = true;
    setBusy(true); setError(null);
    api.telemetry(applied.start, applied.end, defaultSignals).then((response) => {
      if (!alive) return;
      setPoints(response.points); setTotal(response.total_points); setDownsampled(response.downsampled);
    }).catch((err: Error) => { if (alive) setError(err.message); }).finally(() => { if (alive) setBusy(false); });
    return () => { alive = false; };
  }, [applied]);

  const apply = () => {
    if (!from || !to) return;
    setManual(true);
    setApplied({ start: asIso(from), end: asIso(to) });
  };
  const resetRange = () => {
    if (!cursor) return;
    setManual(false);
    const range = defaultRange(cursor, metadata?.start);
    setFrom(range.startInput);
    setTo(range.endInput);
    setApplied({ start: range.start, end: range.end });
  };
  const rangeLabel = applied ? `${new Date(applied.start).toLocaleString("id-ID")} — ${new Date(applied.end).toLocaleString("id-ID")}` : "Pilih rentang waktu";
  const last = points.at(-1);
  return <>
    <PageIntro title="Telemetri" description="Tekanan, suhu oli, dan arus motor per menit. Tarik batang di bawah grafik untuk memperbesar rentang." actions={<button className="button button-outline" onClick={resetRange} disabled={!cursor}><RotateCcw size={14} />6 jam terakhir</button>} />
    <Panel title="Rentang waktu" subtitle={rangeLabel}>
      <div className="telemetry-filter-row"><label>Dari<input type="datetime-local" value={from} onChange={(event) => setFrom(event.target.value)} /></label><label>Sampai<input type="datetime-local" value={to} onChange={(event) => setTo(event.target.value)} /></label><button className="button button-primary" onClick={apply}>Terapkan</button><span className="filter-count">{busy ? "Memuat…" : `${formatNumber(total, 0)} titik${downsampled ? ", diringkas" : ""}`}</span></div>
    </Panel>
    {error && <div className="inline-error">{error}</div>}
    <div className="chart-grid two-columns">
      <Panel title="Tekanan udara" subtitle="bar" className="chart-panel"><TelemetryChart data={points} signals={["TP2", "TP3"]} cursor={cursor} unit="bar" /><div className="chart-legend"><span><i style={{ background: "var(--color-series-tp2)" }} />TP2, intake</span><span><i style={{ background: "var(--color-series-tp3)" }} />TP3, discharge</span></div></Panel>
      <Panel title="Suhu oli dan arus motor" className="chart-panel"><TelemetryChart data={points} signals={["Oil_temperature", "Motor_current"]} cursor={cursor} /><div className="chart-legend"><span><i style={{ background: "var(--color-series-oil)" }} />Suhu oli, °C</span><span><i style={{ background: "var(--color-series-motor)" }} />Arus motor, A</span></div></Panel>
    </div>
    <Panel title="Pembacaan terakhir" subtitle={last ? new Date(last.timestamp).toLocaleString("id-ID") : "Belum ada data pada rentang ini"}>
      <div className="reading-row">{defaultSignals.map((signal) => <div className="reading-cell" key={signal}><span>{signalNames[signal]}</span><strong>{formatNumber(typeof last?.values[signal] === "number" ? last.values[signal] as number : null, 2)}<small>{signalUnits[signal]}</small></strong></div>)}</div>
    </Panel>
  </>;
}
