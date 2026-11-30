import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, Calculator, ChevronDown, ChevronUp, RotateCcw, SlidersHorizontal } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PageIntro } from "../../components/shared/PageIntro";
import { Panel } from "../../components/shared/Panel";
import { useReplay } from "../../app/ReplayContext";
import { api } from "../../lib/api";
import { formatNumber } from "../../lib/utils";
import type { AlarmRecord, ROIRequest, ROIResponse, ROICosts } from "../../types/api";

const fields: { key: keyof ROICosts; label: string; step: number; suffix: string }[] = [
  { key: "kegagalan_per_unit_tahun", label: "Kegagalan per unit per tahun", step: 0.1, suffix: "kejadian" },
  { key: "downtime_jam_per_kegagalan", label: "Downtime per kegagalan", step: 0.5, suffix: "jam" },
  { key: "biaya_downtime_per_jam", label: "Biaya downtime per jam", step: 0.05, suffix: "UB/jam" },
  { key: "biaya_perbaikan_darurat", label: "Perbaikan darurat", step: 0.1, suffix: "UB" },
  { key: "biaya_perbaikan_terencana", label: "Perbaikan terencana", step: 0.1, suffix: "UB" },
  { key: "biaya_inspeksi", label: "Inspeksi per alarm palsu", step: 0.01, suffix: "UB" },
  { key: "interval_penggantian_bulan", label: "Interval preventif", step: 1, suffix: "bulan" },
  { key: "biaya_penggantian_preventif", label: "Penggantian preventif", step: 0.1, suffix: "UB" },
  { key: "kegagalan_lolos_preventif", label: "Kegagalan lolos preventif", step: 0.05, suffix: "rasio" },
  { key: "biaya_sistem", label: "Biaya sistem prediktif", step: 0.1, suffix: "UB/tahun" },
];
const scenarioLabels: Record<ROIRequest["scenario"], string> = {
  "Batas rendah": "Low",
  Dasar: "Base",
  "Batas tinggi": "High",
};
function rupiahFromUb(amount: number, rate: number) {
  return formatRupiah(amount * rate);
}
function formatRupiah(amount: number) {
  const sign = amount < 0 ? "-" : "";
  const value = Math.abs(amount);
  return value >= 1_000_000_000
    ? `${sign}Rp ${formatNumber(value / 1_000_000_000, 2)} miliar`
    : value >= 1_000_000
      ? `${sign}Rp ${formatNumber(value / 1_000_000, 1)} juta`
      : `${sign}Rp ${formatNumber(value, 0)}`;
}
function formatRupiahAxis(amount: number) {
  const value = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";
  if (value >= 1_000_000_000) return `${sign}Rp ${formatNumber(value / 1_000_000_000, 1)} M`;
  if (value >= 1_000_000) return `${sign}Rp ${formatNumber(value / 1_000_000, 0)} jt`;
  return `${sign}Rp ${formatNumber(value, 0)}`;
}
function formatSignedRupiah(amount: number) {
  return amount > 0 ? `+${formatRupiah(amount)}` : formatRupiah(amount);
}
function savingDecision(amountUb: number, rate: number, comparison: "Reaktif" | "Preventif") {
  if (amountUb > 0) return `Hemat ${rupiahFromUb(amountUb, rate)}/tahun vs ${comparison.toLowerCase()}`;
  if (amountUb < 0) return `Lebih mahal ${rupiahFromUb(Math.abs(amountUb), rate)}/tahun vs ${comparison.toLowerCase()}`;
  return `Biaya setara dengan ${comparison.toLowerCase()}`;
}
const chartColors: Record<string, string> = { Reaktif: "#ef7666", Preventif: "#f5b84f", Prediktif: "#41d5b3" };
const parameterLabels: Record<string, string> = {
  kegagalan_per_unit_tahun: "Kegagalan per unit per tahun",
  downtime_jam_per_kegagalan: "Downtime per kegagalan",
  biaya_downtime_per_jam: "Biaya downtime per jam",
  biaya_perbaikan_darurat: "Perbaikan darurat",
  biaya_perbaikan_terencana: "Perbaikan terencana",
  biaya_inspeksi: "Inspeksi per alarm palsu",
  interval_penggantian_bulan: "Interval penggantian preventif",
  biaya_penggantian_preventif: "Biaya penggantian preventif",
  kegagalan_lolos_preventif: "Kegagalan lolos preventif",
  biaya_sistem: "Biaya sistem prediktif per tahun",
};

export function RoiPage() {
  const { cursor } = useReplay();
  const [scenario, setScenario] = useState<ROIRequest["scenario"]>("Dasar");
  const [data, setData] = useState<ROIResponse | null>(null);
  const [alarms, setAlarms] = useState<AlarmRecord[]>([]);
  const [costs, setCosts] = useState<Partial<ROICosts>>({});
  const [assumptionsExpanded, setAssumptionsExpanded] = useState(true);
  const [sensitivityComparison, setSensitivityComparison] = useState<"Reaktif" | "Preventif">("Reaktif");
  const [costLogHighlighted, setCostLogHighlighted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const costLogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    setBusy(true); setError(null);
    api.roi({ scenario, costs }).then((result) => { if (alive) setData(result); }).catch((err: Error) => { if (alive) setError(err.message); }).finally(() => { if (alive) setBusy(false); });
    return () => { alive = false; };
  }, [scenario, costs]);

  useEffect(() => {
    if (!cursor) { setAlarms([]); return; }
    let alive = true;
    api.alarms(cursor, 1000).then((result) => { if (alive) setAlarms(result.filter((alarm) => alarm.highest_status === "Merah")); }).catch((err: Error) => { if (alive) setError(err.message); });
    return () => { alive = false; };
  }, [cursor]);

  const selected = data?.selected;
  const chartData = useMemo(() => selected ? Object.entries(selected.annual_costs).map(([name, value]) => ({ name, biaya: value, rupiah: rupiahFromUb(value, data?.rupiah_per_ub ?? 50_000_000) })) : [], [selected, data?.rupiah_per_ub]);
  const sensitivityChartData = useMemo(() => {
    if (!data || !selected) return [];
    const baseline = sensitivityComparison === "Reaktif" ? selected.savings_vs_reactive : selected.savings_vs_preventive;
    const lowKey = sensitivityComparison === "Reaktif" ? "low_savings_vs_reactive" : "low_savings_vs_preventive";
    const highKey = sensitivityComparison === "Reaktif" ? "high_savings_vs_reactive" : "high_savings_vs_preventive";
    return data.sensitivity.map((item) => {
      const lowImpact = (item[lowKey] - baseline) * data.rupiah_per_ub;
      const highImpact = (item[highKey] - baseline) * data.rupiah_per_ub;
      return {
        parameter: item.parameter,
        label: parameterLabels[item.parameter] ?? item.parameter,
        lowAssumption: item.low_assumption,
        highAssumption: item.high_assumption,
        lowImpact,
        highImpact,
        impactRange: Math.abs(highImpact - lowImpact),
      };
    }).filter((item) => item.impactRange > 0).sort((a, b) => b.impactRange - a.impactRange);
  }, [data, selected, sensitivityComparison]);
  const sensitivityAxisLimit = Math.max(1_000_000, ...sensitivityChartData.flatMap((item) => [Math.abs(item.lowImpact), Math.abs(item.highImpact)])) * 1.12;
  const cheapestStrategy = chartData.reduce<{ name: string; biaya: number } | null>((best, item) => !best || item.biaya < best.biaya ? item : best, null);
  const newestAlarms = useMemo(() => [...alarms].sort((a, b) => new Date(b.red_started_at ?? b.started_at).getTime() - new Date(a.red_started_at ?? a.started_at).getTime()), [alarms]);
  const eventCostTotals = useMemo(() => {
    if (!data) return null;
    return Object.fromEntries(Object.entries(data.per_failure_costs).map(([strategy, amount]) => [strategy, amount == null ? null : amount * alarms.length])) as Record<"Reaktif" | "Preventif" | "Prediktif", number | null>;
  }, [alarms.length, data]);
  const updateCost = (key: keyof ROICosts, raw: string) => {
    if (raw === "") { setCosts((previous) => { const next = { ...previous }; delete next[key]; return next; }); return; }
    setCosts((previous) => ({ ...previous, [key]: Number(raw) }));
  };
  const revealReplayCostLog = () => {
    setCostLogHighlighted(true);
    costLogRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    costLogRef.current?.focus({ preventScroll: true });
    window.setTimeout(() => setCostLogHighlighted(false), 2200);
  };

  return <>
    <PageIntro eyebrow="MAINTENANCE ECONOMICS" title="Simulasi biaya & ROI" description="Ubah asumsi biaya untuk membandingkan biaya tahunan tiga strategi pemeliharaan." actions={<button className="button button-outline" onClick={() => setCosts({})}><RotateCcw size={14} />Reset costs</button>} />
    <div className={`roi-top-grid ${assumptionsExpanded ? "" : "assumptions-collapsed"}`}><Panel title="Asumsi biaya" subtitle="Satuan biaya dalam unit biaya (UB)" action={<div className="roi-panel-actions"><span className="small-label"><SlidersHorizontal size={14} />DAPAT DIUBAH</span><button className="button button-outline roi-collapse-toggle" aria-expanded={assumptionsExpanded} aria-controls="roi-assumptions-content" onClick={() => setAssumptionsExpanded((expanded) => !expanded)}>{assumptionsExpanded ? <><ChevronUp size={14} />Minimize</> : <><ChevronDown size={14} />Expand</>}</button></div>}>
      <div id="roi-assumptions-content" hidden={!assumptionsExpanded}>
      <div className="roi-unit-callout"><span>Nilai konversi ilustratif</span><strong>1 UB = Rp {formatNumber((data?.rupiah_per_ub ?? 50_000_000) / 1_000_000, 0)} juta</strong><small>Asumsi nilai biaya dari laporan proyek</small></div>
      <div className="scenario-tabs">{(["Batas rendah", "Dasar", "Batas tinggi"] as const).map((item) => <button key={item} className={scenario === item ? "selected" : ""} onClick={() => { setScenario(item); setCosts({}); }}>{scenarioLabels[item]}</button>)}</div>
      <div className="roi-form-grid">{fields.map(({ key, label, step, suffix }) => <label className="roi-field" key={key}><span>{label}</span><div><input type="number" min="0" step={step} value={costs[key] ?? selected?.costs[key] ?? ""} placeholder={selected ? String(selected.costs[key]) : ""} onChange={(event) => updateCost(key, event.target.value)} /><small>{suffix}</small></div></label>)}</div>
      <div className="detection-basis"><span className="basis-info"><Calculator size={15} />Metrik deteksi dari status hybrid pada laporan walk-forward</span><span>Recall resmi <strong>{data ? formatNumber(data.detection_basis.official_recall * 100, 0) : "—"}%</strong></span><span>FP Merah <strong>{data ? formatNumber(data.detection_basis.false_red_alarms_per_week, 2) : "—"}</strong> / minggu</span></div>
      </div>{!assumptionsExpanded && <div className="roi-collapsed-summary">Asumsi disembunyikan · Skenario {scenario}</div>}</Panel><Panel title="Biaya operasional per tahun" subtitle={`Skenario ${scenario} · ${busy ? "menghitung…" : "estimasi biaya"}`} className="roi-chart-panel"><div className="roi-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={chartData} margin={{ top: 8, right: 14, bottom: 4, left: -12 }}><CartesianGrid stroke="#26332f" strokeDasharray="3 5" vertical={false} /><XAxis dataKey="name" tick={{ fill: "#e8efeb", fontSize: 12, fontWeight: 600 }} axisLine={{ stroke: "#53635a" }} tickLine={false} /><YAxis tick={{ fill: "#d0dbd4", fontSize: 11 }} axisLine={false} tickLine={false} /><Tooltip contentStyle={{ background: "#18211f", border: "1px solid #2b3a35", borderRadius: 12, color: "#eef3f0", fontSize: 13 }} itemStyle={{ color: "#e8efeb" }} labelStyle={{ color: "#c5d2ca", marginBottom: 5 }} formatter={(value) => [`${formatNumber(Number(value), 2)} UB · ${rupiahFromUb(Number(value), data?.rupiah_per_ub ?? 50_000_000)}`, "Biaya tahunan"]} /><Bar dataKey="biaya" radius={[6, 6, 0, 0]}>{chartData.map((item) => <Cell key={item.name} fill={chartColors[item.name]} />)}</Bar></BarChart></ResponsiveContainer></div><p className="roi-currency-note">Penghematan tahunan: {selected ? rupiahFromUb(selected.savings_vs_reactive, data?.rupiah_per_ub ?? 50_000_000) : "—"} vs reaktif | {selected ? rupiahFromUb(selected.savings_vs_preventive, data?.rupiah_per_ub ?? 50_000_000) : "—"} vs preventif</p><div className="roi-highlights"><div><span>ROI vs reaktif</span><strong className={(selected?.roi_vs_reactive_percent ?? 0) >= 0 ? "positive" : "negative"}>{selected ? `${formatNumber(selected.roi_vs_reactive_percent, 1)}%` : "—"}</strong></div><div><span>ROI vs preventif</span><strong className={(selected?.roi_vs_preventive_percent ?? 0) >= 0 ? "positive" : "negative"}>{selected ? `${formatNumber(selected.roi_vs_preventive_percent, 1)}%` : "—"}</strong></div></div></Panel></div>
    {error && <div className="inline-error">{error}</div>}
    <Panel title="Ringkasan keputusan" subtitle={`Skenario ${scenario} · nilai biaya ilustratif`} className="roi-decision-panel">
      <ul className="roi-decision-list">
        <li><span>Strategi dengan biaya tahunan terendah</span><strong>{cheapestStrategy && data ? `${cheapestStrategy.name} · ${rupiahFromUb(cheapestStrategy.biaya, data.rupiah_per_ub)}/tahun` : "—"}</strong></li>
        <li><span>Prediktif dibanding Reaktif</span><strong>{selected && data ? savingDecision(selected.savings_vs_reactive, data.rupiah_per_ub, "Reaktif") : "—"}</strong></li>
        <li><span>Prediktif dibanding Preventif</span><strong>{selected && data ? savingDecision(selected.savings_vs_preventive, data.rupiah_per_ub, "Preventif") : "—"}</strong></li>
        <li><span>Asumsi paling berpengaruh vs {sensitivityComparison.toLowerCase()}</span><strong>{sensitivityChartData[0] ? `${sensitivityChartData[0].label} · rentang ${formatRupiah(sensitivityChartData[0].impactRange)}` : "Belum ada rentang skenario"}</strong></li>
      </ul>
    </Panel>
    <div className="roi-bottom-grid">
      <Panel title="Analisis sensitivitas" subtitle={`Dampak pada penghematan tahunan prediktif vs ${sensitivityComparison.toLowerCase()}`} className="roi-sensitivity-panel">
        <div className="sensitivity-comparison-tabs" role="group" aria-label="Pilih pembanding sensitivitas">
          {(["Reaktif", "Preventif"] as const).map((item) => <button key={item} className={sensitivityComparison === item ? "selected" : ""} onClick={() => setSensitivityComparison(item)}>Vs {item}</button>)}
        </div>
        {sensitivityChartData.length > 0 ? <div className="roi-sensitivity-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={sensitivityChartData} layout="vertical" margin={{ top: 8, right: 12, bottom: 20, left: 4 }} barGap={2}>
          <CartesianGrid stroke="#26332f" strokeDasharray="3 5" horizontal={false} />
          <XAxis type="number" domain={[-sensitivityAxisLimit, sensitivityAxisLimit]} tick={{ fill: "#aab8b0", fontSize: 10 }} tickFormatter={formatRupiahAxis} axisLine={{ stroke: "#53635a" }} tickLine={false} />
          <YAxis type="category" dataKey="label" width={154} tick={{ fill: "#d0dbd4", fontSize: 10 }} axisLine={false} tickLine={false} />
          <ReferenceLine x={0} stroke="#89978f" strokeWidth={1.5} />
          <Tooltip contentStyle={{ background: "#18211f", border: "1px solid #2b3a35", borderRadius: 12, color: "#eef3f0", fontSize: 12 }} itemStyle={{ color: "#e8efeb" }} labelStyle={{ color: "#c5d2ca", marginBottom: 5 }} formatter={(value, name, item) => { const row = item.payload as (typeof sensitivityChartData)[number]; const assumption = name === "Batas rendah" ? row.lowAssumption : row.highAssumption; const suffix = fields.find((field) => field.key === row.parameter)?.suffix ?? ""; return [`${formatSignedRupiah(Number(value))} · asumsi ${formatNumber(assumption, 2)} ${suffix}`, String(name)]; }} />
          <Bar dataKey="lowImpact" name="Batas rendah" fill="#f5b84f" radius={[0, 4, 4, 0]} barSize={8} />
          <Bar dataKey="highImpact" name="Batas tinggi" fill="#41d5b3" radius={[0, 4, 4, 0]} barSize={8} />
        </BarChart></ResponsiveContainer></div> : <div className="empty-state sensitivity-empty">Tidak ada perubahan penghematan pada rentang skenario ini.</div>}
        <div className="sensitivity-legend"><span><i className="low" />Batas rendah</span><span><i className="high" />Batas tinggi</span></div>
        <p className="sensitivity-explanation">Batang menunjukkan perubahan penghematan dari nilai skenario yang dipilih. Ke kanan berarti penghematan bertambah; ke kiri berarti berkurang. Asumsi lain tetap. Parameter yang nilainya sama pada batas rendah dan tinggi tidak ditampilkan.</p>
      </Panel>
      <Panel title="Titik impas" subtitle="Kondisi ketika ROI terhadap reaktif mencapai 0%">
        <div className="break-even-list">{data?.break_even.map((item) => <div className="break-even-row" key={item.parameter}><span>{parameterLabels[item.parameter] ?? item.parameter}</span><div className="break-even-value">{item.titik_impas == null ? <strong>Tidak tercapai dalam rentang uji</strong> : item.parameter === "kegagalan_per_unit_tahun" ? <strong>{formatNumber(item.titik_impas, 3)} kejadian/unit/tahun</strong> : <><strong>{formatNumber(item.titik_impas, 3)} UB{item.parameter === "biaya_sistem" ? "/tahun" : ""}</strong><small>≈ {rupiahFromUb(item.titik_impas, data?.rupiah_per_ub ?? 50_000_000)}{item.parameter === "biaya_sistem" ? "/tahun" : ""}</small><button className="button button-outline break-even-log-link" onClick={revealReplayCostLog}><ArrowDown size={13} />View replay cost log</button></>}</div></div>)}</div>
      </Panel>
    </div>
    <div className="note-card"><Calculator size={18} /><div><strong>Simulasi berbasis asumsi, bukan harga operasional aktual</strong><p>Dasar perhitungan alarm mengikuti laporan. Angka rupiah dihitung dari UB sebagai ilustrasi; ubah asumsi biaya operasional sebelum memakai angka ini untuk keputusan investasi.</p></div><span>1 UB = {rupiahFromUb(1, data?.rupiah_per_ub ?? 50_000_000)}</span></div>
    <div id="roi-replay-cost-log" ref={costLogRef} className="roi-cost-log-anchor" tabIndex={-1}>
    <Panel title="Log estimasi biaya selama replay" subtitle="Alarm Merah yang sudah dilewati posisi replay saat ini" className={`roi-log-panel ${costLogHighlighted ? "is-highlighted" : ""}`}>
      <div className="roi-replay-totals-label">Total estimasi untuk {alarms.length} alarm yang sudah dilewati</div>
      {eventCostTotals && <div className="roi-replay-totals">{(["Reaktif", "Preventif", "Prediktif"] as const).map((strategy) => { const amount = eventCostTotals[strategy]; return <div className={`roi-replay-total ${strategy.toLowerCase()}`} key={strategy}><span>{strategy}</span><strong>{amount == null ? "—" : `${formatNumber(amount, 2)} UB`}</strong><small>{amount == null || !data ? "Belum dapat dihitung" : rupiahFromUb(amount, data.rupiah_per_ub)}</small></div>; })}</div>}
      <div className="table-wrap roi-failure-log-wrap"><table className="data-table roi-failure-log"><thead><tr><th>Waktu alarm Merah</th><th>Durasi</th><th>Pemicu</th><th>Reaktif</th><th>Preventif</th><th>Prediktif</th></tr></thead><tbody>
        {newestAlarms.map((alarm) => <tr key={alarm.id}><td>{new Date(alarm.red_started_at ?? alarm.started_at).toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</td><td>{formatNumber(alarm.duration_minutes, 0)} menit</td><td><strong>{alarm.trigger ?? "-"}</strong></td>{(["Reaktif", "Preventif", "Prediktif"] as const).map((strategy) => { const amount = data?.per_failure_costs[strategy]; return <td className="roi-log-cost" key={strategy}><strong>{amount == null ? "—" : `${formatNumber(amount, 2)} UB`}</strong><small>{amount == null || !data ? "Belum dapat dihitung" : rupiahFromUb(amount, data.rupiah_per_ub)}</small></td>; })}</tr>)}
        {!alarms.length && <tr><td className="roi-log-empty" colSpan={6}>Belum ada alarm Merah yang dilewati replay.</td></tr>}
      </tbody></table></div>
      <p className="sensitivity-explanation">Baris muncul dari episode alarm Merah pada data replay sampai posisi saat ini dan mengikuti filter waktu replay. Dataset replay tidak menyediakan label kegagalan aktual per menit, jadi alarm Merah dipakai sebagai kejadian pemicu estimasi, bukan bukti mesin benar-benar gagal. Biaya per baris adalah biaya tahunan tiap strategi dibagi asumsi kegagalan per tahun; angka ini simulasi, bukan tagihan aktual.</p>
    </Panel>
    </div>
  </>;
}
