import { PageIntro } from "../../components/shared/PageIntro";
import { Panel } from "../../components/shared/Panel";
import { useReplay } from "../../app/ReplayContext";
import { RUL_STAGES } from "../../lib/status";
import { formatNumber, formatTimestamp } from "../../lib/utils";

const memberNames: Record<string, string> = { rf: "Random Forest", xgb_dangkal: "XGBoost dangkal", xgb_sedang: "XGBoost sedang" };

// Informasi untuk penilai: kinerja validasi, susunan model, ambang per bulan, dan batasan RUL.
export function ModelPage() {
  const { metadata } = useReplay();
  const model = metadata?.model_summary;
  const seen = new Set(model?.rul_stages_seen ?? []);
  return <>
    <PageIntro title="Tentang model" description="Kinerja validasi walk-forward April sampai Agustus 2020, susunan model, dan batasannya." />
    <div className="chart-grid two-columns model-grid">
      <Panel title="Kinerja deteksi" subtitle="Validasi walk-forward pada 16 kejadian historis">
        <div className="model-summary">
          <div className="summary-stat"><span className="label">Kejadian terdeteksi</span><strong>{model?.hybrid_events_detected ?? "—"}</strong><small>termasuk {model?.hybrid_official_detected ?? "—"} kegagalan resmi</small></div>
          <div className="summary-stat"><span className="label">Alarm Kritis palsu</span><strong>{model?.hybrid_false_alarm_episodes ?? "—"}</strong><small>{model?.hybrid_false_alarms_per_week == null ? "—" : `${formatNumber(model.hybrid_false_alarms_per_week, 2)} per minggu`}</small></div>
        </div>
      </Panel>
      <Panel title="Model anomali">
        <dl className="definition-list">
          <div><dt>Jenis</dt><dd>{model?.anomaly_members.length ? model.anomaly_members.map((m) => memberNames[m] ?? m).join(" + ") : "Ensemble Random Forest + dua XGBoost"}</dd></div>
          <div><dt>Kalibrasi</dt><dd>{model?.anomaly_calibration ?? "Isotonic"}, ECE {model?.calibrated_ece == null ? "—" : formatNumber(model.calibrated_ece, 4)}</dd></div>
          <div><dt>{model?.anomaly_features.length ?? 9} fitur proses</dt><dd className="mono">{model?.anomaly_features.join(", ") || "—"}</dd></div>
          <div><dt>Status gabungan</dt><dd>Status Kritis ditentukan gabungan skor model, IsolationForest, dan aturan cold start. Skor di atas ambang belum tentu Kritis.</dd></div>
        </dl>
      </Panel>
      <Panel title="Ambang skor per bulan" subtitle="Ambang dipilih ulang tiap bulan dari data latih sebelumnya">
        <dl className="definition-list">{model?.monthly_thresholds.map((item) => <div key={item.month}><dt>{new Date(`${item.month}-01T00:00:00`).toLocaleDateString("id-ID", { month: "long", year: "numeric" })}</dt><dd>{item.supervised_active ? `${formatNumber((item.threshold ?? 0) * 100, 0)}%` : "Model belum aktif, memakai aturan cold start"}</dd></div>)}</dl>
        <p className="muted-footnote">Ambang berbeda tiap bulan, jadi skor mentah tidak bisa dibaca sebagai peluang rusak. Halaman pemantauan menampilkan skor dibanding ambang bulan berjalan.</p>
      </Panel>
      <Panel title="Model RUL dan batasannya">
        <dl className="definition-list">
          <div><dt>Mulai aktif</dt><dd>{model?.rul_first_at ? formatTimestamp(model.rul_first_at) : "—"}. Sebelumnya belum ada cukup riwayat untuk perkiraan.</dd></div>
          <div><dt>MAE sebelum kegagalan</dt><dd>{model?.rul_mae_pre_failure_hours == null ? "—" : `${formatNumber(model.rul_mae_pre_failure_hours, 1)} jam`}</dd></div>
          <div><dt>Tahap yang muncul</dt><dd>{RUL_STAGES.map((stage) => `${stage.label} ${seen.has(stage.key) ? "muncul" : "tidak pernah muncul"}`).join(", ")}.</dd></div>
          <div><dt>Temuan</dt><dd>Perkiraan RUL hanya mengambil beberapa nilai tetap lalu langsung turun ke 0 saat kegagalan. Tahap Waspada dan Darurat tidak pernah muncul, jadi model belum memberi peringatan bertahap 24 sampai 72 jam sebelum kegagalan.</dd></div>
        </dl>
      </Panel>
    </div>
  </>;
}
