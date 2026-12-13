import { useEffect, useState } from "react";
import { Info } from "lucide-react";
import { useReplay } from "../../app/ReplayContext";
import { StatusShadeLegend, TelemetryChart } from "../../components/charts/TelemetryChart";
import { PageIntro } from "../../components/shared/PageIntro";
import { Panel } from "../../components/shared/Panel";
import { api } from "../../lib/api";
import { RUL_STAGES, rulApprox, rulRange, rulStageLabel } from "../../lib/status";
import { formatNumber, formatTimestamp, localTimestamp } from "../../lib/utils";
import type { TelemetryPoint } from "../../types/api";

const stageClass = (stage?: string | null) => stage?.toLowerCase() ?? "unavailable";

export function RulPage() {
  const { current, cursor, metadata } = useReplay();
  const [points, setPoints] = useState<TelemetryPoint[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!cursor) return;
    const end = new Date(cursor), start = new Date(end.getTime() - 24 * 60 * 60_000);
    api.telemetry(localTimestamp(start), localTimestamp(end), ["TP3"], 1000).then((result) => setPoints(result.points)).catch((err: Error) => setError(err.message));
  }, [cursor]);
  const summary = metadata?.model_summary;
  const seen = new Set(summary?.rul_stages_seen ?? []);
  const approx = rulApprox(current?.rul_hours);
  const band = rulRange(current?.rul_lower, current?.rul_upper);
  const rulStart = summary?.rul_first_at;
  const beforeStart = !approx && rulStart && cursor && new Date(cursor) < new Date(rulStart);
  return <>
    <PageIntro title="Sisa umur (RUL)" description="Perkiraan kasar sisa waktu operasi sebelum kegagalan, dibatasi 72 jam, beserta rentang 80%." />
    <div className="rul-main-grid">
      <section className={`rul-card stage-${stageClass(current?.rul_stage)}`} aria-label="Perkiraan RUL saat ini">
        <span className="label">Perkiraan saat ini</span>
        <div className="rul-value">{approx ?? "—"}</div>
        <div className="rul-days">{approx ? (band ? `Rentang 80%: ${band}` : "Rentang belum tersedia") : beforeStart ? `Model RUL mulai aktif ${formatTimestamp(rulStart, { hour: undefined, minute: undefined })}` : "Belum ada perkiraan pada waktu ini"}</div>
        <div className={`rul-stage-pill stage-pill-${stageClass(current?.rul_stage)}`}>{rulStageLabel(current?.rul_stage)}</div>
        <p className="rul-interval">Model hanya memberi beberapa nilai tetap, jadi angka dibulatkan ke hari.</p>
      </section>
      <Panel title="Tahap risiko" subtitle="Tahap yang tidak pernah muncul selama replay ditandai">
        <div className="stage-list">{RUL_STAGES.map((stage) => {
          const never = summary && !seen.has(stage.key);
          return <div key={stage.key} className={`stage-row ${current?.rul_stage === stage.key ? "current" : ""} ${never ? "never" : ""}`}>
            <i className={`stage-bar ${stage.bar}`} />
            <div><strong>{stage.label}</strong><small>{never ? "Belum pernah muncul di replay" : stage.note}</small></div>
            <span>{stage.range}</span>
          </div>;
        })}</div>
      </Panel>
    </div>
    <Panel title="RUL 24 jam terakhir" subtitle="Garis putus-putus menandai posisi replay"><TelemetryChart data={points} signals={["rul_hours"]} cursor={cursor} unit="jam" /><div className="chart-legend"><StatusShadeLegend /></div>{error && <div className="inline-error">{error}</div>}</Panel>
    <div className="note-card warning-note"><Info size={18} /><div><strong>Perkiraan, bukan jadwal penggantian</strong><p>MAE sebelum kegagalan {summary?.rul_mae_pre_failure_hours == null ? "—" : `${formatNumber(summary.rul_mae_pre_failure_hours, 1)} jam`}. {seen.has("Warning") || seen.has("Critical") ? "" : "Tahap Waspada dan Darurat tidak pernah muncul: perkiraan langsung turun ke 0 saat kegagalan, jadi validasi belum membuktikan peringatan 24 sampai 72 jam sebelumnya."}</p></div></div>
  </>;
}
