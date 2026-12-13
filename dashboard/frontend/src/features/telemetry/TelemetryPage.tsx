import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { PageIntro } from "../../components/shared/PageIntro";
import { Panel } from "../../components/shared/Panel";
import { StatusShadeLegend, TelemetryChart } from "../../components/charts/TelemetryChart";
import { api } from "../../lib/api";
import { findRange, SIGNAL_LABEL, SIGNAL_UNIT } from "../../lib/status";
import { asIso, formatNumber, formatTimestamp, localInputValue } from "../../lib/utils";
import { useReplay } from "../../app/ReplayContext";
import type { TelemetryPoint } from "../../types/api";

const defaultSignals = ["TP2", "TP3", "Oil_temperature", "Motor_current"];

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
  const { cursor, metadata, normalRanges } = useReplay();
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
  const rangeLabel = applied ? `${formatTimestamp(applied.start)} sampai ${formatTimestamp(applied.end)}` : "Pilih rentang waktu";
  const last = points.at(-1);
  // Pita normal hanya untuk sinyal dengan satu kelompok nilai; TP2 dan arus motor bergantung pada mode beban.
  const tp3 = findRange(normalRanges, "TP3", null);
  const oil = findRange(normalRanges, "Oil_temperature", null);
  const loaded = findRange(normalRanges, "Motor_current", "berbeban");
  const idle = findRange(normalRanges, "Motor_current", "tanpa_beban");
  return <>
    <PageIntro title="Telemetri" description="Tekanan, suhu oli, dan arus motor per menit. Tarik batang di bawah grafik untuk memperbesar rentang." actions={<button className="button button-outline" onClick={resetRange} disabled={!cursor}><RotateCcw size={14} />6 jam terakhir</button>} />
    <Panel title="Rentang waktu" subtitle={rangeLabel}>
      <div className="telemetry-filter-row"><label>Dari<input type="datetime-local" value={from} onChange={(event) => setFrom(event.target.value)} /></label><label>Sampai<input type="datetime-local" value={to} onChange={(event) => setTo(event.target.value)} /></label><button className="button button-primary" onClick={apply}>Terapkan</button><span className="filter-count">{busy ? "Memuat…" : `${formatNumber(total, 0)} titik${downsampled ? ", diringkas" : ""}`}</span></div>
    </Panel>
    {error && <div className="inline-error">{error}</div>}
    <Panel title="Tekanan udara" subtitle="bar" className="chart-panel chart-stack">
      <TelemetryChart data={points} signals={["TP2", "TP3"]} cursor={cursor} unit="bar" normalRange={tp3} />
      <div className="chart-legend"><span><i style={{ background: "var(--color-series-tp2)" }} />TP2, intake</span><span><i style={{ background: "var(--color-series-tp3)" }} />TP3, discharge</span>{tp3 && <span><i className="shade-swatch ok" />Normal TP3 {formatNumber(tp3.low, 1)} sampai {formatNumber(tp3.high, 1)} bar</span>}<StatusShadeLegend /></div>
    </Panel>
    <div className="chart-grid two-columns">
      <Panel title="Suhu oli" subtitle="°C" className="chart-panel">
        <TelemetryChart data={points} signals={["Oil_temperature"]} cursor={cursor} unit="°C" normalRange={oil} />
        <div className="chart-legend"><span><i style={{ background: "var(--color-series-oil)" }} />Suhu oli</span>{oil && <span><i className="shade-swatch ok" />Normal {formatNumber(oil.low, 1)} sampai {formatNumber(oil.high, 1)} °C</span>}</div>
      </Panel>
      <Panel title="Arus motor" subtitle="A" className="chart-panel">
        <TelemetryChart data={points} signals={["Motor_current"]} cursor={cursor} unit="A" />
        <div className="chart-legend"><span><i style={{ background: "var(--color-series-motor)" }} />Arus motor</span>{loaded && idle && <span>Normal berbeban {formatNumber(loaded.low, 1)} sampai {formatNumber(loaded.high, 1)} A, tanpa beban {formatNumber(idle.low, 1)} sampai {formatNumber(idle.high, 1)} A</span>}</div>
      </Panel>
    </div>
    <Panel title="Pembacaan terakhir" subtitle={last ? formatTimestamp(last.timestamp) : "Belum ada data pada rentang ini"}>
      <div className="reading-row">{defaultSignals.map((signal) => <div className="reading-cell" key={signal}><span>{SIGNAL_LABEL[signal]}</span><strong>{formatNumber(typeof last?.values[signal] === "number" ? last.values[signal] as number : null, 2)}<small>{SIGNAL_UNIT[signal]}</small></strong></div>)}</div>
    </Panel>
  </>;
}
