import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { useReplay } from "../../app/ReplayContext";
import { TelemetryChart } from "../../components/charts/TelemetryChart";
import { PageIntro } from "../../components/shared/PageIntro";
import { Panel } from "../../components/shared/Panel";
import { StatusBadge } from "../../components/shared/StatusBadge";
import { api } from "../../lib/api";
import { formatNumber, localTimestamp } from "../../lib/utils";
import type { TelemetryPoint } from "../../types/api";

const memberNames: Record<string, string> = { rf: "Random Forest", xgb_dangkal: "XGBoost dangkal", xgb_sedang: "XGBoost sedang" };

export function AnomalyPage() {
  const { current, cursor, metadata } = useReplay();
  const [points, setPoints] = useState<TelemetryPoint[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!cursor) return;
    const end = new Date(cursor), start = new Date(end.getTime() - 7 * 24 * 60 * 60_000);
    api.telemetry(localTimestamp(start), localTimestamp(end), ["TP3"], 1000).then((result) => setPoints(result.points)).catch((err: Error) => setError(err.message));
  }, [cursor]);
  const probability = current?.probability;
  const model = metadata?.model_summary;
  const threshold = current?.threshold;
  const above = probability != null && threshold != null && probability >= threshold;
  return <>
    <PageIntro title="Deteksi anomali" description="Skor model terkalibrasi per menit dan status gabungan yang menentukan alarm." />
    <div className="kpi-grid three">
      <div className="kpi"><span className="label">Skor anomali</span><div className="kpi-value">{probability == null ? "—" : `${formatNumber(probability * 100, 1)}%`}</div><div className="kpi-sub">{probability == null ? "Model belum aktif pada waktu ini" : above ? "Di atas ambang bulan ini" : "Di bawah ambang bulan ini"}</div></div>
      <div className="kpi"><span className="label">Ambang bulan ini</span><div className="kpi-value">{threshold == null || !current?.model_active ? "—" : `${formatNumber(threshold * 100, 0)}%`}</div><div className="kpi-sub">{current?.model_active ? "Dipilih dari data latih" : "April: aturan cold start"}</div></div>
      <div className="kpi"><span className="label">Status gabungan</span><div>{current && <StatusBadge status={current.status} large />}</div><div className="kpi-sub">Pemicu: {current?.trigger && current.trigger !== "-" ? current.trigger : "tidak ada"}</div></div>
    </div>
    <div className="chart-grid two-columns">
      <Panel title="Skor anomali 7 hari terakhir" subtitle="Skor terkalibrasi dibanding ambang bulan berjalan" className="chart-panel"><TelemetryChart data={points} signals={["p_terkalibrasi"]} cursor={cursor} percent unit="" /><div className="chart-legend"><span><i style={{ background: "var(--color-series-score)" }} />Skor terkalibrasi</span><span><i style={{ background: "var(--color-series-threshold)" }} />Ambang</span></div>{error && <div className="inline-error">{error}</div>}</Panel>
      <Panel title="Arti status"><div className="status-explainer">
        <div><StatusBadge status="Hijau" /><p>Tidak ada alarm.</p></div>
        <div><StatusBadge status="Kuning" /><p>IsolationForest melihat pola tidak biasa. Pantau, tanpa notifikasi.</p></div>
        <div><StatusBadge status="Merah" /><p>Model terkalibrasi menyatakan pola kegagalan (atau cold start di April). Notifikasi dikirim.</p></div>
        <div><StatusBadge status="Abu-abu" /><p>Data sensor tidak cukup untuk dinilai.</p></div>
      </div></Panel>
    </div>
    <div className="chart-grid two-columns">
      <Panel title="Model">
        <dl className="definition-list">
          <div><dt>Jenis</dt><dd>{model?.anomaly_members.length ? model.anomaly_members.map((m) => memberNames[m] ?? m).join(" + ") : "Ensemble Random Forest + dua XGBoost"}</dd></div>
          <div><dt>Kalibrasi</dt><dd>{model?.anomaly_calibration ?? "Isotonic"}, ECE {model?.calibrated_ece == null ? "—" : formatNumber(model.calibrated_ece, 4)}</dd></div>
          <div><dt>{model?.anomaly_features.length ?? 9} fitur proses</dt><dd className="mono">{model?.anomaly_features.join(", ") || "—"}</dd></div>
        </dl>
      </Panel>
      <Panel title="Ambang per bulan">
        <dl className="definition-list">{model?.monthly_thresholds.map((item) => <div key={item.month}><dt>{new Date(`${item.month}-01T00:00:00`).toLocaleDateString("id-ID", { month: "long", year: "numeric" })}</dt><dd>{item.supervised_active ? `${formatNumber((item.threshold ?? 0) * 100, 0)}%` : "Model belum aktif, memakai aturan cold start"}</dd></div>)}</dl>
      </Panel>
    </div>
    <div className="note-card warning-note"><AlertTriangle size={18} /><div><strong>Skor bukan jaminan kegagalan</strong><p>Skor dikalibrasi pada 16 kejadian dari satu unit. Status Merah juga memakai aturan IsolationForest, jadi tidak ditentukan oleh skor saja.</p></div></div>
  </>;
}
