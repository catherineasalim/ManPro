import { useEffect, useState } from "react";
import { Info } from "lucide-react";
import { useReplay } from "../../app/ReplayContext";
import { TelemetryChart } from "../../components/charts/TelemetryChart";
import { PageIntro } from "../../components/shared/PageIntro";
import { Panel } from "../../components/shared/Panel";
import { api } from "../../lib/api";
import { formatNumber, localTimestamp } from "../../lib/utils";
import type { TelemetryPoint } from "../../types/api";

const stageClass = (stage?: string | null) => stage?.toLowerCase() ?? "unavailable";
const stages = [
  { name: "Failure", note: "Pola kegagalan sedang berlangsung", range: "0 jam", bar: "red" },
  { name: "Critical", note: "Perlu inspeksi segera", range: "≤ 6 jam", bar: "coral" },
  { name: "Warning", note: "Jadwalkan evaluasi kondisi", range: "6 sampai 24 jam", bar: "amber" },
  { name: "Normal", note: "Di luar jendela peringatan", range: "> 24 jam", bar: "mint" },
];

export function RulPage() {
  const { current, cursor, metadata } = useReplay();
  const [points, setPoints] = useState<TelemetryPoint[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!cursor) return;
    const end = new Date(cursor), start = new Date(end.getTime() - 24 * 60 * 60_000);
    api.telemetry(localTimestamp(start), localTimestamp(end), ["TP3"], 1000).then((result) => setPoints(result.points)).catch((err: Error) => setError(err.message));
  }, [cursor]);
  const value = current?.rul_hours;
  const summary = metadata?.model_summary;
  return <>
    <PageIntro title="Sisa umur (RUL)" description="Perkiraan sisa jam operasi sebelum kegagalan, dibatasi 72 jam, beserta tahap risiko dan rentang 80%." />
    <div className="rul-main-grid">
      <section className={`rul-card stage-${stageClass(current?.rul_stage)}`} aria-label="Perkiraan RUL saat ini">
        <span className="label">Perkiraan saat ini</span>
        <div className="rul-value">{value == null ? "—" : formatNumber(value, 1)}<span>{value == null ? "" : "jam"}</span></div>
        <div className="rul-days">{value == null ? "Belum ada perkiraan pada waktu ini" : `Sekitar ${formatNumber(value / 24, 1)} hari`}</div>
        <div className={`rul-stage-pill stage-pill-${stageClass(current?.rul_stage)}`}>{current?.rul_stage ?? "Tidak tersedia"}</div>
        <div className="rul-interval"><span>Rentang 80%</span><strong>{current?.rul_lower == null || current?.rul_upper == null ? "—" : `${formatNumber(current.rul_lower, 1)} sampai ${formatNumber(current.rul_upper, 1)} jam`}</strong></div>
      </section>
      <Panel title="Tahap risiko">
        <div className="stage-list">{stages.map((stage) => <div key={stage.name} className={`stage-row ${current?.rul_stage === stage.name ? "current" : ""}`}><i className={`stage-bar ${stage.bar}`} /><div><strong>{stage.name}</strong><small>{stage.note}</small></div><span>{stage.range}</span></div>)}</div>
      </Panel>
    </div>
    <Panel title="RUL 24 jam terakhir" subtitle="Garis putus-putus menandai posisi replay"><TelemetryChart data={points} signals={["rul_hours"]} cursor={cursor} unit="jam" />{error && <div className="inline-error">{error}</div>}</Panel>
    <div className="note-card warning-note"><Info size={18} /><div><strong>Perkiraan, bukan jadwal penggantian</strong><p>MAE sebelum kegagalan {summary?.rul_mae_pre_failure_hours == null ? "—" : `${formatNumber(summary.rul_mae_pre_failure_hours, 1)} jam`}, recall tahap Critical {summary?.rul_critical_recall == null ? "—" : `${formatNumber(summary.rul_critical_recall * 100, 0)}%`}. Validasi belum membuktikan peringatan 24 sampai 72 jam sebelum kegagalan.</p></div></div>
  </>;
}
