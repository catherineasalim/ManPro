import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Gauge, Thermometer, Waves, Zap } from "lucide-react";
import { Link } from "react-router-dom";
import { PageIntro } from "../../components/shared/PageIntro";
import { Panel } from "../../components/shared/Panel";
import { Sparkline } from "../../components/charts/TelemetryChart";
import { api } from "../../lib/api";
import { formatNumber, formatTimestamp, localTimestamp } from "../../lib/utils";
import { useReplay } from "../../app/ReplayContext";
import { cssVar } from "../../lib/tokens";
import type { Status, TelemetryPoint } from "../../types/api";

const metrics = [
  { key: "TP3", label: "Tekanan discharge (TP3)", unit: "bar", icon: Waves },
  { key: "TP2", label: "Tekanan intake (TP2)", unit: "bar", icon: Gauge },
  { key: "Oil_temperature", label: "Suhu oli", unit: "°C", icon: Thermometer },
  { key: "Motor_current", label: "Arus motor", unit: "A", icon: Zap },
];
const statusTitle: Record<Status, string> = { Hijau: "Aman", Kuning: "Perhatian", Merah: "Kritis", "Abu-abu": "Data kosong" };
const statusColor: Record<Status, string> = { Hijau: cssVar("--color-ok"), Kuning: cssVar("--color-warn"), Merah: cssVar("--color-bad"), "Abu-abu": cssVar("--color-idle") };

function getActuator(value: number | boolean | null | undefined) {
  if (value === null || value === undefined) return "Tidak tersedia";
  return Number(value) >= 0.5 ? "Aktif, berbeban" : "Tidak aktif";
}

export function OverviewPage() {
  const { current, cursor, metadata } = useReplay();
  const [recent, setRecent] = useState<TelemetryPoint[]>([]);
  const [day, setDay] = useState<TelemetryPoint[]>([]);
  const model = metadata?.model_summary;
  const currentTime = formatTimestamp(current?.timestamp ?? cursor);
  const status = current?.status ?? "Abu-abu";

  useEffect(() => {
    if (!cursor) return;
    let alive = true;
    const end = new Date(cursor);
    api.telemetry(localTimestamp(new Date(end.getTime() - 6 * 3_600_000)), cursor, metrics.map((m) => m.key), 240).then((r) => { if (alive) setRecent(r.points); }).catch(() => undefined);
    api.telemetry(localTimestamp(new Date(end.getTime() - 24 * 3_600_000)), cursor, ["TP3"], 288).then((r) => { if (alive) setDay(r.points); }).catch(() => undefined);
    return () => { alive = false; };
  }, [cursor]);

  const alertText = useMemo(() => {
    if (!current) return "Menunggu data replay.";
    if (current.status === "Abu-abu") return "Data sensor tidak cukup untuk menyimpulkan kondisi mesin.";
    if (current.status === "Merah") return "Pola kegagalan terdeteksi. Jadwalkan perbaikan terencana sekarang.";
    if (current.status === "Kuning") return "Pola sensor tidak biasa. Pantau dan cek fisik pada jadwal berikutnya.";
    return "Tidak ada alarm. Kompresor bekerja normal.";
  }, [current]);

  // Porsi waktu tiap status dalam 24 jam terakhir.
  const share = useMemo(() => {
    const counts: Record<Status, number> = { Hijau: 0, Kuning: 0, Merah: 0, "Abu-abu": 0 };
    day.forEach((p) => { counts[p.status] += 1; });
    const total = day.length || 1;
    return (Object.keys(counts) as Status[]).map((s) => ({ status: s, pct: counts[s] / total * 100 })).filter((s) => s.pct > 0);
  }, [day]);

  return <>
    <PageIntro title="Ringkasan mesin" description={`Kondisi kompresor pada ${currentTime}.`} />
    <section className={`status-hero hero-${status.replace("-", "").toLowerCase()}`} aria-label="Status saat ini">
      <div className="hero-main">
        <div className="hero-status-row"><h2><span className="sr-only">Status saat ini: </span>{current ? statusTitle[status] : "Memuat…"}</h2></div>
        <p>{alertText}</p>
        <div className="hero-meta"><span>Pemicu <strong>{current?.trigger && current.trigger !== "-" ? current.trigger : "tidak ada"}</strong></span><span>Skor anomali <strong>{current?.probability == null ? "—" : `${formatNumber(current.probability * 100, 1)}%`}</strong>{current?.threshold != null && current.model_active ? ` dari ambang ${formatNumber(current.threshold * 100, 0)}%` : ""}</span></div>
      </div>
      <div className="hero-rul">
        <span className="label">Perkiraan RUL</span>
        <strong>{current?.rul_hours == null ? "—" : formatNumber(current.rul_hours, 1)}{current?.rul_hours != null && <small>jam</small>}</strong>
        <p>{current?.rul_stage ? `Tahap ${current.rul_stage}` : "Belum tersedia pada waktu ini"}{current?.rul_lower != null && current.rul_upper != null ? `, rentang ${formatNumber(current.rul_lower, 0)} sampai ${formatNumber(current.rul_upper, 0)} jam` : ""}</p>
      </div>
    </section>

    <div className="metric-grid">{metrics.map(({ key, label, unit, icon: Icon }) => {
      const value = current?.sensors[key];
      const numeric = typeof value === "number" ? value : null;
      const values = recent.map((p) => p.values[key]).filter((v): v is number => typeof v === "number");
      const mean = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
      return <div className="metric-card" key={key}>
        <div className="metric-head"><span className="label">{label}</span><Icon size={16} /></div>
        <div className="metric-value">{formatNumber(numeric, 2)}<span>{unit}</span></div>
        <div className="metric-delta">{mean == null ? "Rata-rata 6 jam belum tersedia" : `Rata-rata 6 jam ${formatNumber(mean, 2)} ${unit}`}</div>
        <Sparkline data={recent} signal={key} />
      </div>;
    })}</div>

    <Panel className="status-strip-panel" title="Status 24 jam terakhir" subtitle="Satu garis = sekitar 5 menit" action={<Link className="text-link" to="/insiden">Log insiden <ArrowRight size={14} /></Link>}>
      <div className="status-strip" role="img" aria-label="Pita status 24 jam">{day.map((p) => <span key={p.timestamp} className={`s-${p.status.replace("-", "").toLowerCase()}`} title={`${formatTimestamp(p.timestamp)}: ${statusTitle[p.status]}`} />)}</div>
      <div className="status-strip-axis"><span>{day[0] ? formatTimestamp(day[0].timestamp) : "—"}</span><span>sekarang</span></div>
      <div className="status-share">{share.map((s) => <span className="legend-chip" key={s.status}><i style={{ background: statusColor[s.status] }} />{statusTitle[s.status]} <strong>{formatNumber(s.pct, 0)}%</strong></span>)}</div>
    </Panel>

    <div className="overview-lower" style={{ marginTop: 16 }}>
      <Panel title="Aktuator kompresor" action={<Link className="text-link" to="/telemetri">Telemetri <ArrowRight size={14} /></Link>}>
        <div className="actuator-list">
          <div className="actuator-row"><span className="actuator-symbol">CMP</span><div><strong>Kompresor</strong><small>Sinyal COMP</small></div><span className={`actuator-state ${current?.sensors.COMP ? "on" : "off"}`}><i />{getActuator(current?.sensors.COMP as number | boolean | null)}</span></div>
          <div className="actuator-row"><span className="actuator-symbol">DV</span><div><strong>Katup elektrik</strong><small>Sinyal DV_eletric, status beban</small></div><span className={`actuator-state ${Number(current?.sensors.DV_eletric ?? 0) >= 0.5 ? "on" : "off"}`}><i />{getActuator(current?.sensors.DV_eletric as number | boolean | null)}</span></div>
        </div>
      </Panel>
      <Panel title="Kinerja model" subtitle="Validasi walk-forward April sampai Agustus 2020" action={<Link className="text-link" to="/anomali">Detail <ArrowRight size={14} /></Link>}>
        <div className="model-summary">
          <div className="summary-stat"><span className="label">Kejadian terdeteksi</span><strong>{model?.hybrid_events_detected ?? "—"}</strong><small>termasuk {model?.hybrid_official_detected ?? "—"} kegagalan resmi</small></div>
          <div className="summary-stat"><span className="label">Alarm Merah palsu</span><strong>{model?.hybrid_false_alarm_episodes ?? "—"}</strong><small>{model?.hybrid_false_alarms_per_week == null ? "—" : `${formatNumber(model.hybrid_false_alarms_per_week, 2)} per minggu`}</small></div>
          <p className="summary-note">RUL belum terbukti memberi peringatan 24 sampai 72 jam sebelum kegagalan, sehingga ditampilkan sebagai tahap dan rentang.</p>
        </div>
      </Panel>
    </div>
  </>;
}
