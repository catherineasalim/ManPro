import { useEffect, useMemo, useState } from "react";
import { Check, ClipboardList, Download, Play, RotateCcw, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useReplay } from "../../app/ReplayContext";
import { StatusShadeLegend, TelemetryChart } from "../../components/charts/TelemetryChart";
import { PageIntro } from "../../components/shared/PageIntro";
import { Panel } from "../../components/shared/Panel";
import { StatusBadge } from "../../components/shared/StatusBadge";
import { api } from "../../lib/api";
import { CATEGORY_CLASS, SIGNAL_SHORT, STATUS_LABEL, timeOnly } from "../../lib/status";
import { formatNumber, formatTimestamp, localTimestamp } from "../../lib/utils";
import type { AlarmRecord, TelemetryPoint } from "../../types/api";

type LevelFilter = "Semua" | "Kuning" | "Merah";

// Catatan teknisi disimpan di browser ini saja (localStorage), per id alarm: backend tidak punya database.
interface Review { checked: boolean; note: string }
const reviewKey = (id: string) => `alarm-review:${id}`;
function readReview(id: string): Review {
  try {
    const raw = window.localStorage.getItem(reviewKey(id));
    if (raw) return { checked: false, note: "", ...JSON.parse(raw) as Partial<Review> };
  } catch { /* penyimpanan tidak tersedia */ }
  return { checked: false, note: "" };
}
function writeReview(id: string, review: Review) {
  try { window.localStorage.setItem(reviewKey(id), JSON.stringify(review)); } catch { /* penyimpanan tidak tersedia */ }
}

const sensorText = (alarm: AlarmRecord, key: string, digits: number, unit: string) =>
  `${formatNumber(typeof alarm.sensors[key] === "number" ? alarm.sensors[key] as number : null, digits)} ${unit}`;

function csvCell(value: string | number | null | undefined) {
  const text = value == null ? "" : String(value);
  return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function IncidentLogPage() {
  const { cursor, setCursor } = useReplay();
  const navigate = useNavigate();
  const [alarms, setAlarms] = useState<AlarmRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState<LevelFilter>("Semua");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reviews, setReviews] = useState<Record<string, Review>>({});
  const [detail, setDetail] = useState<TelemetryPoint[]>([]);

  useEffect(() => {
    if (!cursor) return;
    api.alarms(cursor, 1000).then(setAlarms).catch((err: Error) => setError(err.message));
  }, [cursor]);

  useEffect(() => {
    setReviews(Object.fromEntries(alarms.map((alarm) => [alarm.id, readReview(alarm.id)])));
  }, [alarms]);

  const invalidRange = Boolean(from && to && new Date(from).getTime() > new Date(to).getTime());
  const filteredAlarms = useMemo(() => {
    if (invalidRange) return [];
    const startAt = from ? new Date(from).getTime() : null;
    // datetime-local has minute precision; include the entire selected end minute.
    const endAt = to ? new Date(to).getTime() + 60_000 - 1 : null;
    return alarms
      .filter((alarm) => level === "Semua" || alarm.highest_status === level)
      .filter((alarm) => {
        const startedAt = new Date(alarm.started_at).getTime();
        return (startAt === null || startedAt >= startAt) && (endAt === null || startedAt <= endAt);
      })
      .slice()
      .reverse();
  }, [alarms, from, invalidRange, level, to]);

  const selected = alarms.find((alarm) => alarm.id === selectedId) ?? null;

  // Grafik detail: 2 jam sebelum sampai 1 jam sesudah alarm mulai.
  useEffect(() => {
    if (!selected) { setDetail([]); return; }
    let alive = true;
    const start = new Date(selected.started_at).getTime();
    api.telemetry(localTimestamp(new Date(start - 2 * 3_600_000)), localTimestamp(new Date(start + 3_600_000)), ["TP3", "Oil_temperature", "Motor_current"], 400)
      .then((result) => { if (alive) setDetail(result.points); }).catch(() => undefined);
    return () => { alive = false; };
  }, [selected]);

  const updateReview = (id: string, change: Partial<Review>) => {
    setReviews((previous) => {
      const next = { ...(previous[id] ?? { checked: false, note: "" }), ...change };
      writeReview(id, next);
      return { ...previous, [id]: next };
    });
  };

  const resetFilters = () => { setLevel("Semua"); setFrom(""); setTo(""); };

  const playFrom = (alarm: AlarmRecord) => {
    setCursor(localTimestamp(new Date(alarm.started_at)));
    navigate("/telemetri");
  };

  const exportCsv = () => {
    const header = ["waktu_mulai", "kritis_mulai", "durasi_menit", "level", "kategori", "kejadian", "pemicu", "TP3_bar", "suhu_oli_C", "arus_motor_A", "sudah_dicek", "catatan"];
    const rows = filteredAlarms.map((alarm) => {
      const review = reviews[alarm.id] ?? { checked: false, note: "" };
      return [alarm.started_at, alarm.red_started_at ?? "", alarm.duration_minutes, STATUS_LABEL[alarm.highest_status], alarm.category ?? "", alarm.event_ids.join(" "), alarm.trigger ?? "",
        alarm.sensors.TP3 as number ?? "", alarm.sensors.Oil_temperature as number ?? "", alarm.sensors.Motor_current as number ?? "", review.checked ? "ya" : "tidak", review.note].map(csvCell).join(",");
    });
    const blob = new Blob([`﻿${[header.join(","), ...rows].join("\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `log-insiden-sampai-${(cursor ?? "").slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const checkedCount = filteredAlarms.filter((alarm) => reviews[alarm.id]?.checked).length;

  return <>
    <PageIntro title="Log insiden" description={`Episode alarm Perhatian dan Kritis sampai ${formatTimestamp(cursor)}. Klik baris untuk melihat sensor di sekitar kejadian.`}
      actions={<button className="button button-outline" onClick={exportCsv} disabled={!filteredAlarms.length}><Download size={14} />Ekspor CSV</button>} />

    {selected && <Panel className="incident-detail" title={`Insiden ${formatTimestamp(selected.started_at)}`}
      subtitle={`${STATUS_LABEL[selected.highest_status]}${selected.red_started_at ? `, Kritis sejak ${timeOnly(selected.red_started_at)}` : ""}, ${selected.duration_minutes} menit${selected.category ? `, ${selected.category.toLowerCase()}` : ""}`}
      action={<div className="page-actions"><button className="button button-primary button-small" onClick={() => playFrom(selected)}><Play size={13} />Putar dari sini</button><button className="icon-button" onClick={() => setSelectedId(null)} aria-label="Tutup detail"><X size={17} /></button></div>}>
      <div className="incident-detail-grid">
        <div>
          <TelemetryChart data={detail} signals={["TP3", "Oil_temperature", "Motor_current"]} cursor={localTimestamp(new Date(selected.started_at))} cursorLabel="alarm mulai" className="chart-medium" />
          <div className="chart-legend"><span><i style={{ background: "var(--color-series-tp3)" }} />TP3, bar</span><span><i style={{ background: "var(--color-series-oil)" }} />Suhu oli, °C</span><span><i style={{ background: "var(--color-series-motor)" }} />Arus motor, A</span><StatusShadeLegend /></div>
          <p className="muted-footnote">Dua jam sebelum sampai satu jam sesudah alarm mulai. Garis putus-putus menandai awal alarm.</p>
        </div>
        <div className="incident-side">
          <h3>{selected.highest_status === "Merah" ? "Kenapa Kritis?" : "Sensor saat alarm mulai"}</h3>
          {selected.top_deviations.length
            ? <ul className="deviation-list">{selected.top_deviations.map((item) => <li key={item.signal}><strong>{SIGNAL_SHORT[item.signal] ?? item.signal} {formatNumber(item.value, 2)} {item.unit}</strong><small>{item.direction} rentang normal {formatNumber(item.low, 1)} sampai {formatNumber(item.high, 1)}</small></li>)}</ul>
            : <p className="muted-footnote">Sensor utama masih dalam rentang normal; alarm berasal dari pola gabungan fitur.</p>}
          <label className="review-check"><input type="checkbox" checked={reviews[selected.id]?.checked ?? false} onChange={(event) => updateReview(selected.id, { checked: event.target.checked })} />Sudah dicek teknisi</label>
          <label className="review-note">Catatan teknisi<textarea rows={3} value={reviews[selected.id]?.note ?? ""} placeholder="Temuan saat cek fisik" onChange={(event) => updateReview(selected.id, { note: event.target.value })} /></label>
          <small className="muted-footnote">Tersimpan di browser ini saja.</small>
        </div>
      </div>
    </Panel>}

    <Panel title="Episode alarm" subtitle={`${filteredAlarms.length} dari ${alarms.length} episode, ${checkedCount} sudah dicek. Alarm dengan jeda kurang dari 30 menit digabung.`}>
      <div className="filter-row">
        <label>Level tertinggi<select className="field" value={level} onChange={(event) => setLevel(event.target.value as LevelFilter)}><option value="Semua">Semua level</option><option value="Kuning">{STATUS_LABEL.Kuning}</option><option value="Merah">{STATUS_LABEL.Merah}</option></select></label>
        <label>Dari<input type="datetime-local" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
        <label>Sampai<input type="datetime-local" value={to} onChange={(event) => setTo(event.target.value)} /></label>
        <button className="button button-outline" onClick={resetFilters}><RotateCcw size={14} />Atur ulang</button>
      </div>
      {error && <div className="inline-error">{error}</div>}
      {invalidRange && <div className="inline-error">Waktu awal harus sebelum atau sama dengan waktu akhir.</div>}
      {alarms.length === 0 ? <div className="empty-state"><div className="empty-icon"><ClipboardList size={22} /></div><strong>Belum ada episode alarm</strong><p>Log akan terisi saat replay mencapai status Perhatian atau Kritis.</p></div>
        : invalidRange ? null
        : filteredAlarms.length === 0 ? <div className="empty-state"><div className="empty-icon"><ClipboardList size={22} /></div><strong>Tidak ada insiden yang cocok</strong><p>Ubah level atau rentang waktu filter untuk melihat insiden lain.</p></div>
        : <div className="table-wrap"><table className="data-table incident-table"><thead><tr><th>Waktu mulai</th><th>Durasi</th><th>Level tertinggi</th><th>Kategori</th><th>Pemicu</th><th>TP3</th><th>Suhu oli</th><th>Arus motor</th><th>Dicek</th></tr></thead><tbody>
          {filteredAlarms.map((alarm) => <tr key={alarm.id} className={`clickable ${alarm.id === selectedId ? "is-selected" : ""}`} onClick={() => setSelectedId(alarm.id)}>
            <td><button className="row-link" onClick={(event) => { event.stopPropagation(); setSelectedId(alarm.id); }}>{formatTimestamp(alarm.started_at)}</button><small>{alarm.red_started_at ? `Kritis ${timeOnly(alarm.red_started_at)}` : "Tidak meningkat ke Kritis"}</small></td>
            <td>{alarm.duration_minutes} mnt</td>
            <td><StatusBadge status={alarm.highest_status} /></td>
            <td>{alarm.category ? <><span className={`category-tag category-${CATEGORY_CLASS[alarm.category]}`}>{alarm.category}</span>{alarm.event_ids.length > 0 && <small>{alarm.event_ids.join(", ")}</small>}</> : <span className="muted-cell">Tidak dinilai</span>}</td>
            <td>{alarm.trigger ?? "—"}</td>
            <td>{sensorText(alarm, "TP3", 2, "bar")}</td>
            <td>{sensorText(alarm, "Oil_temperature", 1, "°C")}</td>
            <td>{sensorText(alarm, "Motor_current", 2, "A")}</td>
            <td>{reviews[alarm.id]?.checked ? <span className="checked-mark"><Check size={14} />Sudah</span> : <span className="muted-cell">Belum</span>}</td>
          </tr>)}
        </tbody></table></div>}
    </Panel>
  </>;
}
