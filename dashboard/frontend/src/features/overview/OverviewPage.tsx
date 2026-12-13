import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Gauge, Thermometer, Waves, Zap } from "lucide-react";
import { Link } from "react-router-dom";
import { PageIntro } from "../../components/shared/PageIntro";
import { Panel } from "../../components/shared/Panel";
import { Sparkline } from "../../components/charts/TelemetryChart";
import { ThresholdMeter } from "../../components/shared/ThresholdMeter";
import { api } from "../../lib/api";
import { formatNumber, formatTimestamp, localTimestamp } from "../../lib/utils";
import { findRange, formatDuration, LOAD_LABEL, loadMode, rulApprox, rulRange, rulStageLabel, SIGNAL_LABEL, SIGNAL_SHORT, STATUS_ACTION, STATUS_LABEL, statusClass, timeOnly } from "../../lib/status";
import { useReplay } from "../../app/ReplayContext";
import { cssVar } from "../../lib/tokens";
import type { Status, TelemetryPoint } from "../../types/api";

const metrics = [
  { key: "TP3", unit: "bar", icon: Waves },
  { key: "TP2", unit: "bar", icon: Gauge },
  { key: "Oil_temperature", unit: "°C", icon: Thermometer },
  { key: "Motor_current", unit: "A", icon: Zap },
];
const statusColor: Record<Status, string> = { Hijau: cssVar("--color-ok"), Kuning: cssVar("--color-warn"), Merah: cssVar("--color-bad"), "Abu-abu": cssVar("--color-idle") };

// Arti sinyal aktuator menurut dokumentasi MetroPT-3: COMP aktif saat kompresor TIDAK mengisap udara
// (mati atau tanpa beban); DV_eletric aktif saat kompresor bekerja berbeban.
function compState(value: number | boolean | null | undefined) {
  const mode = loadMode(value as number | null);
  if (mode === null) return { text: "Tidak tersedia", on: false };
  if (mode === "peralihan") return { text: "Beralih dalam menit ini", on: false };
  return mode === "berbeban" ? { text: "Terbuka, mengisap udara", on: true } : { text: "Tertutup, tanpa beban", on: false };
}
function dvState(value: number | boolean | null | undefined) {
  if (value === null || value === undefined) return { text: "Tidak tersedia", on: false };
  return Number(value) >= 0.5 ? { text: "Aktif, berbeban", on: true } : { text: "Tidak aktif", on: false };
}

export function OverviewPage() {
  const { current, cursor, metadata, normalRanges } = useReplay();
  const [recent, setRecent] = useState<TelemetryPoint[]>([]);
  const [day, setDay] = useState<TelemetryPoint[]>([]);
  const currentTime = formatTimestamp(current?.timestamp ?? cursor);
  const status = current?.status ?? "Abu-abu";
  const mode = loadMode(current?.sensors.COMP as number | null);
  const rulStart = metadata?.model_summary?.rul_first_at;

  useEffect(() => {
    if (!cursor) return;
    let alive = true;
    const end = new Date(cursor);
    api.telemetry(localTimestamp(new Date(end.getTime() - 6 * 3_600_000)), cursor, metrics.map((m) => m.key), 240).then((r) => { if (alive) setRecent(r.points); }).catch(() => undefined);
    api.telemetry(localTimestamp(new Date(end.getTime() - 24 * 3_600_000)), cursor, ["TP3"], 288).then((r) => { if (alive) setDay(r.points); }).catch(() => undefined);
    return () => { alive = false; };
  }, [cursor]);

  // Sejak kapan status sekarang berlaku.
  const since = useMemo(() => {
    if (!current?.status_since) return null;
    const minutes = (new Date(current.timestamp).getTime() - new Date(current.status_since).getTime()) / 60_000 + 1;
    const sameDay = new Date(current.status_since).toDateString() === new Date(current.timestamp).toDateString();
    return `${STATUS_LABEL[current.status]} sejak ${sameDay ? timeOnly(current.status_since) : formatTimestamp(current.status_since)}, ${formatDuration(minutes)}`;
  }, [current]);

  // Sensor yang sedang di luar rentang normal, diurutkan menurut jaraknya dari rentang.
  const deviations = useMemo(() => {
    if (!current) return [];
    return metrics.flatMap(({ key, unit }) => {
      const value = current.sensors[key];
      const range = findRange(normalRanges, key, mode);
      if (typeof value !== "number" || !range) return [];
      const width = Math.max(range.high - range.low, 1e-6);
      const distance = value > range.high ? (value - range.high) / width : value < range.low ? (range.low - value) / width : 0;
      return distance > 0 ? [{ key, value, unit, range, distance, direction: value > range.high ? "di atas" : "di bawah" }] : [];
    }).sort((a, b) => b.distance - a.distance).slice(0, 3);
  }, [current, mode, normalRanges]);

  // Porsi waktu tiap status dalam 24 jam terakhir.
  const share = useMemo(() => {
    const counts: Record<Status, number> = { Hijau: 0, Kuning: 0, Merah: 0, "Abu-abu": 0 };
    day.forEach((p) => { counts[p.status] += 1; });
    const total = day.length || 1;
    return (Object.keys(counts) as Status[]).map((s) => ({ status: s, pct: counts[s] / total * 100 })).filter((s) => s.pct > 0);
  }, [day]);

  const rulText = rulApprox(current?.rul_hours);
  const rulBand = rulRange(current?.rul_lower, current?.rul_upper);
  const beforeRul = !rulText && rulStart && cursor && new Date(cursor) < new Date(rulStart);
  const comp = compState(current?.sensors.COMP as number | null);
  const dv = dvState(current?.sensors.DV_eletric as number | null);
  const alerting = status === "Kuning" || status === "Merah";

  return <>
    <PageIntro title="Ringkasan mesin" description={`Kondisi kompresor pada ${currentTime}.`} actions={<Link className="text-link" to="/model">Tentang model <ArrowRight size={14} /></Link>} />
    <section className={`status-hero hero-${statusClass(status)}`} aria-label="Status saat ini">
      <div className="hero-main">
        <div className="hero-status-row"><h2><span className="sr-only">Status saat ini: </span>{current ? STATUS_LABEL[status] : "Memuat…"}</h2></div>
        {since && <p className="hero-since">{since}</p>}
        <p>{current ? STATUS_ACTION[status] : "Menunggu data replay."}</p>
        <div className="hero-meta">
          <span>Pemicu <strong>{current?.trigger && current.trigger !== "-" ? current.trigger : "tidak ada"}</strong></span>
          <span className="hero-score">Skor anomali <ThresholdMeter probability={current?.probability} threshold={current?.model_active ? current?.threshold : null} compact /></span>
        </div>
        {alerting && <div className="hero-why">
          <strong>{status === "Merah" ? "Kenapa Kritis?" : "Kenapa Perhatian?"}</strong>
          {deviations.length
            ? <ul>{deviations.map((item) => <li key={item.key}>{SIGNAL_SHORT[item.key]} {formatNumber(item.value, item.key === "Oil_temperature" ? 1 : 2)} {item.unit}, {item.direction} normal ({formatNumber(item.range.low, 1)} sampai {formatNumber(item.range.high, 1)})</li>)}</ul>
            : <p>Semua sensor utama masih dalam rentang normal. Alarm berasal dari pola gabungan fitur, bukan satu sensor.</p>}
        </div>}
        <p className="hero-note">Status ditentukan gabungan skor model, IsolationForest, dan aturan, jadi skor di atas ambang belum tentu Kritis.</p>
        <div className="hero-actions"><Link className="button button-outline button-small" to="/insiden">Lihat di log insiden <ArrowRight size={14} /></Link></div>
      </div>
      <div className="hero-rul">
        <span className="label">Perkiraan sisa umur (RUL)</span>
        <strong>{rulText ?? "—"}</strong>
        <p>{rulText ? `Tahap ${rulStageLabel(current?.rul_stage)}${rulBand ? `, rentang ${rulBand}` : ""}` : beforeRul ? `Model RUL mulai aktif ${formatTimestamp(rulStart, { hour: undefined, minute: undefined })}` : "Belum tersedia pada waktu ini"}</p>
      </div>
    </section>

    <div className="metric-grid">{metrics.map(({ key, unit, icon: Icon }) => {
      const value = current?.sensors[key];
      const numeric = typeof value === "number" ? value : null;
      const values = recent.map((p) => p.values[key]).filter((v): v is number => typeof v === "number");
      const mean = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
      const range = findRange(normalRanges, key, mode);
      const outside = numeric != null && range != null && (numeric < range.low || numeric > range.high);
      const split = key === "TP2" || key === "Motor_current";
      return <div className={`metric-card ${outside ? "out-of-range" : ""}`} key={key}>
        <div className="metric-head"><span className="label">{SIGNAL_LABEL[key]}</span><Icon size={16} /></div>
        <div className="metric-value">{formatNumber(numeric, 2)}<span>{unit}</span></div>
        <div className="metric-range">{range
          ? <>{outside ? "Di luar normal" : "Normal"} {formatNumber(range.low, 1)} sampai {formatNumber(range.high, 1)} {unit}{split && mode ? `, saat ${LOAD_LABEL[mode]}` : ""}</>
          : split && mode === "peralihan" ? "Kompresor sedang beralih beban" : "Rentang normal belum tersedia"}</div>
        <div className="metric-delta">{mean == null ? "Rata-rata 6 jam belum tersedia" : `Rata-rata 6 jam ${formatNumber(mean, 2)} ${unit}`}</div>
        <Sparkline data={recent} signal={key} />
      </div>;
    })}</div>

    <Panel className="status-strip-panel" title="Status 24 jam terakhir" subtitle="Satu garis = sekitar 5 menit" action={<Link className="text-link" to="/insiden">Log insiden <ArrowRight size={14} /></Link>}>
      <div className="status-strip" role="img" aria-label="Pita status 24 jam">{day.map((p) => <span key={p.timestamp} className={`s-${statusClass(p.status)}`} title={`${formatTimestamp(p.timestamp)}: ${STATUS_LABEL[p.status]}`} />)}</div>
      <div className="status-strip-axis"><span>{day[0] ? formatTimestamp(day[0].timestamp) : "—"}</span><span>sekarang</span></div>
      <div className="status-share">{share.map((s) => <span className="legend-chip" key={s.status}><i style={{ background: statusColor[s.status] }} />{STATUS_LABEL[s.status]} <strong>{formatNumber(s.pct, 0)}%</strong></span>)}</div>
    </Panel>

    <Panel className="actuator-panel" title="Aktuator kompresor" action={<Link className="text-link" to="/telemetri">Telemetri <ArrowRight size={14} /></Link>}>
      <div className="actuator-list two">
        <div className="actuator-row"><span className="actuator-symbol">CMP</span><div><strong>Katup intake</strong><small>Sinyal COMP, aktif saat tidak mengisap udara</small></div><span className={`actuator-state ${comp.on ? "on" : "off"}`}><i />{comp.text}</span></div>
        <div className="actuator-row"><span className="actuator-symbol">DV</span><div><strong>Katup keluaran</strong><small>Sinyal DV_eletric, aktif saat berbeban</small></div><span className={`actuator-state ${dv.on ? "on" : "off"}`}><i />{dv.text}</span></div>
      </div>
    </Panel>
  </>;
}
