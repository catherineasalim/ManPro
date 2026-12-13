import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Link } from "react-router-dom";
import { useReplay } from "../../app/ReplayContext";
import { StatusShadeLegend, TelemetryChart } from "../../components/charts/TelemetryChart";
import { PageIntro } from "../../components/shared/PageIntro";
import { Panel } from "../../components/shared/Panel";
import { StatusBadge } from "../../components/shared/StatusBadge";
import { ThresholdMeter } from "../../components/shared/ThresholdMeter";
import { api } from "../../lib/api";
import { STATUS_MEANING } from "../../lib/status";
import { formatNumber, localTimestamp } from "../../lib/utils";
import type { Status, TelemetryPoint } from "../../types/api";

const ORDER: Status[] = ["Hijau", "Kuning", "Merah", "Abu-abu"];

export function AnomalyPage() {
  const { current, cursor } = useReplay();
  const [points, setPoints] = useState<TelemetryPoint[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!cursor) return;
    const end = new Date(cursor), start = new Date(end.getTime() - 7 * 24 * 60 * 60_000);
    api.telemetry(localTimestamp(start), localTimestamp(end), ["TP3"], 1000).then((result) => setPoints(result.points)).catch((err: Error) => setError(err.message));
  }, [cursor]);
  const threshold = current?.model_active ? current?.threshold : null;
  return <>
    <PageIntro title="Deteksi anomali" description="Skor model dibanding ambang bulan berjalan, dan status gabungan yang menentukan alarm." />
    <div className="kpi-grid three">
      <div className="kpi"><span className="label">Skor anomali</span><div className="kpi-meter"><ThresholdMeter probability={current?.probability} threshold={threshold} /></div><div className="kpi-sub">{threshold == null ? "April memakai aturan cold start" : `Ambang bulan ini ${formatNumber(threshold * 100, 0)}%, dipilih dari data latih`}</div></div>
      <div className="kpi"><span className="label">Status gabungan</span><div>{current && <StatusBadge status={current.status} large />}</div><div className="kpi-sub">Pemicu: {current?.trigger && current.trigger !== "-" ? current.trigger : "tidak ada"}</div></div>
      <div className="kpi kpi-note"><span className="label">Cara membaca</span><p>Status ditentukan gabungan skor model, IsolationForest, dan aturan, jadi skor di atas ambang belum tentu Kritis.</p></div>
    </div>
    <div className="chart-grid two-columns">
      <Panel title="Skor dibanding ambang, 7 hari terakhir" subtitle="1,0 = tepat di ambang bulan itu; ambang yang berganti tiap bulan jadi garis rata" className="chart-panel"><TelemetryChart data={points} signals={["score_ratio"]} cursor={cursor} /><div className="chart-legend"><span><i style={{ background: "var(--color-series-score)" }} />Skor ÷ ambang</span><span><i style={{ background: "var(--color-series-threshold)" }} />Ambang</span><StatusShadeLegend /></div>{error && <div className="inline-error">{error}</div>}</Panel>
      <Panel title="Arti status"><div className="status-explainer">
        {ORDER.map((status) => <div key={status}><StatusBadge status={status} /><p>{STATUS_MEANING[status]}</p></div>)}
      </div></Panel>
    </div>
    <div className="note-card warning-note"><AlertTriangle size={18} /><div><strong>Skor bukan jaminan kegagalan</strong><p>Skor dikalibrasi pada 16 kejadian dari satu unit. Susunan model dan ambang tiap bulan ada di <Link className="inline-link" to="/model">Tentang model</Link>.</p></div></div>
  </>;
}
