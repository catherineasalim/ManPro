import { useEffect, useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PageIntro } from "../../components/shared/PageIntro";
import { Panel } from "../../components/shared/Panel";
import { chartTheme } from "../../components/charts/TelemetryChart";
import { cssVar, token } from "../../lib/tokens";
import { useReplay } from "../../app/ReplayContext";
import { api } from "../../lib/api";
import { formatNumber, formatTimestamp } from "../../lib/utils";
import type { AlarmRecord, ROICosts, ROIRequest, ROIResponse } from "../../types/api";

type Strategy = "Reaktif" | "Preventif" | "Prediktif";
type Scenario = ROIRequest["scenario"];
const STRATEGIES: Strategy[] = ["Reaktif", "Preventif", "Prediktif"];
const SCENARIOS: Scenario[] = ["Batas rendah", "Dasar", "Batas tinggi"];
const STRATEGY_TOKENS: Record<Strategy, string> = { Reaktif: "--color-series-reaktif", Preventif: "--color-series-preventif", Prediktif: "--color-series-prediktif" };

// Komponen biaya tahunan, mengikuti rumus laporan. Jumlahnya sama dengan biaya tahunan dari backend.
const COMPONENTS = [
  { key: "downtime", label: "Downtime", color: "--color-series-reaktif" },
  { key: "darurat", label: "Perbaikan darurat", color: "--color-series-preventif" },
  { key: "terjadwal", label: "Penggantian terjadwal", color: "--color-cost-terjadwal" },
  { key: "terencana", label: "Perbaikan terencana", color: "--color-series-prediktif" },
  { key: "inspeksi", label: "Inspeksi alarm", color: "--color-cost-inspeksi" },
  { key: "sistem", label: "Biaya sistem", color: "--color-cost-sistem" },
] as const;

const fields: { key: keyof ROICosts; label: string; step: number; suffix: string }[] = [
  { key: "kegagalan_per_unit_tahun", label: "Kegagalan per tahun", step: 0.1, suffix: "kali" },
  { key: "downtime_jam_per_kegagalan", label: "Downtime per kegagalan", step: 0.5, suffix: "jam" },
  { key: "biaya_downtime_per_jam", label: "Biaya downtime", step: 0.05, suffix: "UB/jam" },
  { key: "biaya_perbaikan_darurat", label: "Perbaikan darurat", step: 0.1, suffix: "UB" },
  { key: "biaya_perbaikan_terencana", label: "Perbaikan terencana", step: 0.1, suffix: "UB" },
  { key: "biaya_inspeksi", label: "Inspeksi per alarm", step: 0.01, suffix: "UB" },
  { key: "interval_penggantian_bulan", label: "Interval penggantian terjadwal", step: 1, suffix: "bulan" },
  { key: "biaya_penggantian_preventif", label: "Biaya penggantian terjadwal", step: 0.1, suffix: "UB" },
  { key: "kegagalan_lolos_preventif", label: "Kegagalan lolos di preventif", step: 0.05, suffix: "porsi" },
  { key: "biaya_sistem", label: "Biaya sistem prediktif", step: 0.1, suffix: "UB/tahun" },
];
const parameterLabels: Record<string, string> = Object.fromEntries(fields.map((field) => [field.key, field.label]));

function rupiah(amount: number) {
  const sign = amount < 0 ? "−" : "";
  const value = Math.abs(amount);
  if (value >= 1e9) return `${sign}Rp ${formatNumber(value / 1e9, 2)} miliar`;
  if (value >= 1e6) return `${sign}Rp ${formatNumber(value / 1e6, 0)} juta`;
  return `${sign}Rp ${formatNumber(value, 0)}`;
}
function rupiahShort(amount: number, signed = false) {
  const sign = amount < 0 ? "−" : signed && amount > 0 ? "+" : "";
  const value = Math.abs(amount);
  if (value >= 1e9) { const m = value / 1e9; return `${sign}${formatNumber(m, Math.abs(m - Math.round(m)) < 0.05 ? 0 : 1)} M`; }
  if (value >= 1e6) return `${sign}${formatNumber(value / 1e6, 0)} jt`;
  return "0";
}
const percent = (value: number | null) => value == null ? "—" : `${formatNumber(value, 0)}%`;
const niceLimit = (raw: number) => { const step = 10 ** Math.floor(Math.log10(Math.max(raw, 1))); return Math.ceil(raw / step / 2) * step * 2; };

type LogKind = "official" | "repeat" | "minor" | "false";
const KIND_LABEL: Record<LogKind, string> = { official: "Kegagalan resmi", repeat: "Kegagalan sama, episode lanjutan", minor: "Kejadian kecil", false: "Alarm palsu" };

// Tiga angka total selama replay: biaya per alarm + biaya tetap (penggantian berkala, sistem) prorata.
function ReplayTotals({ totals, days }: { totals: Record<Strategy, number>; days: number }) {
  const cheapest = STRATEGIES.reduce((best, s) => (totals[s] < totals[best] ? s : best), STRATEGIES[0]);
  return <div className="roi-totals">
    {STRATEGIES.map((s) => {
      const gap = totals[s] - totals[cheapest];
      return <div key={s} className={`roi-total ${s === cheapest ? "is-cheapest" : ""}`} style={{ "--series": cssVar(STRATEGY_TOKENS[s]) } as React.CSSProperties}>
        <span><i aria-hidden="true" />Total {s.toLowerCase()}</span>
        <strong>{rupiah(totals[s])}</strong>
        <small>{s === cheapest ? "Paling hemat" : `${rupiah(gap)} lebih mahal`}</small>
      </div>;
    })}
    <p className="roi-totals-note">Selama {formatNumber(days, 0)} hari replay, termasuk biaya tetap tiap strategi yang dibagi rata per hari.</p>
  </div>;
}

export function RoiPage() {
  const { cursor, metadata } = useReplay();
  const [scenario, setScenario] = useState<Scenario>("Dasar");
  const [costs, setCosts] = useState<Partial<ROICosts>>({});
  const [data, setData] = useState<ROIResponse | null>(null);
  const [alarms, setAlarms] = useState<AlarmRecord[]>([]);
  const [comparison, setComparison] = useState<"Reaktif" | "Preventif">("Reaktif");
  const [showAllLog, setShowAllLog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const rate = data?.rupiah_per_ub ?? 50_000_000;
  const selected = data?.selected;
  const c = selected?.costs;

  // Ranking strategi untuk skenario terpilih.
  const ranking = useMemo(() => selected ? STRATEGIES.map((name) => ({ name, ub: selected.annual_costs[name] })).sort((a, b) => a.ub - b.ub) : [], [selected]);
  const best = ranking[0];

  // Rincian biaya per strategi (rupiah per tahun).
  const breakdown = useMemo(() => {
    if (!c || !data) return [];
    const { official_recall: recall, false_red_alarms_per_week: fpw } = data.detection_basis;
    const n = c.kegagalan_per_unit_tahun;
    const downtime = c.downtime_jam_per_kegagalan * c.biaya_downtime_per_jam;
    const tp = n * recall, fn = n - tp;
    const rows: Record<Strategy, Record<string, number>> = {
      Reaktif: { downtime: n * downtime, darurat: n * c.biaya_perbaikan_darurat },
      Preventif: { terjadwal: (12 / c.interval_penggantian_bulan) * c.biaya_penggantian_preventif, downtime: n * c.kegagalan_lolos_preventif * downtime, darurat: n * c.kegagalan_lolos_preventif * c.biaya_perbaikan_darurat },
      Prediktif: { terencana: tp * c.biaya_perbaikan_terencana, downtime: fn * downtime, darurat: fn * c.biaya_perbaikan_darurat, inspeksi: fpw * 52 * c.biaya_inspeksi, sistem: c.biaya_sistem },
    };
    return STRATEGIES.map((name) => {
      const parts = Object.fromEntries(COMPONENTS.map(({ key }) => [key, (rows[name][key] ?? 0) * rate]));
      return { name, ...parts, total: selected!.annual_costs[name] * rate };
    });
  }, [c, data, rate, selected]);
  const usedComponents = COMPONENTS.filter(({ key }) => breakdown.some((row) => Number((row as unknown as Record<string, number>)[key]) > 0));

  // Perbandingan tiga skenario dalam satu grafik.
  const scenarioChart = useMemo(() => data ? data.scenarios.map((row) => ({ name: row.name, ...Object.fromEntries(STRATEGIES.map((s) => [s, row.annual_costs[s] * rate])) })) : [], [data, rate]);

  const sensitivity = useMemo(() => {
    if (!data || !selected) return [];
    const baseline = comparison === "Reaktif" ? selected.savings_vs_reactive : selected.savings_vs_preventive;
    return data.sensitivity.map((item) => {
      const low = (comparison === "Reaktif" ? item.low_savings_vs_reactive : item.low_savings_vs_preventive) - baseline;
      const high = (comparison === "Reaktif" ? item.high_savings_vs_reactive : item.high_savings_vs_preventive) - baseline;
      return { parameter: item.parameter, label: parameterLabels[item.parameter] ?? item.parameter, low: low * rate, high: high * rate, lowAssumption: item.low_assumption, highAssumption: item.high_assumption, range: Math.abs(high - low) * rate };
    }).filter((item) => item.range > 0).sort((a, b) => b.range - a.range);
  }, [data, selected, comparison, rate]);
  const sensitivityLimit = useMemo(() => niceLimit(Math.max(1e6, ...sensitivity.flatMap((item) => [Math.abs(item.low), Math.abs(item.high)]))), [sensitivity]);

  // Biaya selama replay: tiap episode Kritis (Merah) diberi biaya menurut kategorinya + biaya tetap prorata.
  const replay = useMemo(() => {
    if (!c || !metadata || !cursor) return null;
    const reactivePerFailure = c.downtime_jam_per_kegagalan * c.biaya_downtime_per_jam + c.biaya_perbaikan_darurat;
    const seen = new Set<string>();
    const rows = [...alarms]
      .sort((a, b) => new Date(a.red_started_at ?? a.started_at).getTime() - new Date(b.red_started_at ?? b.started_at).getTime())
      .map((alarm) => {
        let kind: LogKind = alarm.category === "Kejadian kecil" ? "minor" : alarm.category === "Kegagalan resmi" ? "official" : "false";
        if (kind === "official") {
          const fresh = alarm.event_ids.filter((id) => !seen.has(id));
          alarm.event_ids.forEach((id) => seen.add(id));
          if (!fresh.length) kind = "repeat";
        }
        const failure = kind === "official";
        const cost: Record<Strategy, number> = {
          Reaktif: failure ? reactivePerFailure : 0,
          Preventif: failure ? c.kegagalan_lolos_preventif * reactivePerFailure : 0,
          Prediktif: failure ? c.biaya_perbaikan_terencana : c.biaya_inspeksi,
        };
        return { alarm, kind, cost, at: new Date(alarm.red_started_at ?? alarm.started_at).getTime() };
      });
    const start = new Date(metadata.start).getTime(), end = new Date(cursor).getTime();
    const yearMs = 365.25 * 86_400_000;
    const fixed: Record<Strategy, number> = { Reaktif: 0, Preventif: (12 / c.interval_penggantian_bulan) * c.biaya_penggantian_preventif, Prediktif: c.biaya_sistem };
    const at = (t: number) => Object.fromEntries(STRATEGIES.map((s) => [s, (rows.filter((r) => r.at <= t).reduce((sum, r) => sum + r.cost[s], 0) + fixed[s] * (t - start) / yearMs) * rate])) as Record<Strategy, number>;
    const series: ({ t: number } & Record<Strategy, number>)[] = [];
    for (let t = start; t < end; t += 86_400_000) series.push({ t, ...at(t) });
    if (end > start) series.push({ t: end, ...at(end) });
    const totals = at(end);
    const failures = rows.filter((r) => r.kind === "official").length;
    return { rows: rows.reverse(), series, totals, failures, inspections: rows.length - failures, days: Math.max(0, (end - start) / 86_400_000) };
  }, [alarms, c, cursor, metadata, rate]);

  const updateCost = (key: keyof ROICosts, raw: string) => {
    setCosts((previous) => {
      const next = { ...previous };
      if (raw === "" || Number.isNaN(Number(raw))) delete next[key]; else next[key] = Number(raw);
      return next;
    });
  };
  const edited = Object.keys(costs).length > 0;
  const recommendation = best?.name === "Prediktif"
    ? "Pasang sistem pemeliharaan prediktif."
    : best?.name === "Preventif" ? "Pertahankan penggantian terjadwal; sistem prediktif belum menguntungkan." : "Strategi reaktif paling murah pada asumsi ini.";

  return <>
    <PageIntro
      title="Biaya & ROI"
      description={`Biaya tahunan satu unit kompresor untuk tiga strategi pemeliharaan. 1 UB = biaya satu perbaikan terencana = ${rupiah(rate)}.`}
      actions={<button className="button button-outline" onClick={() => setCosts({})} disabled={!edited}><RotateCcw size={14} />Kembali ke asumsi {scenario.toLowerCase()}</button>}
    />
    {error && <div className="inline-error" style={{ marginBottom: 16 }}>{error}</div>}

    <section className={`decision-hero ${best && best.name !== "Prediktif" ? "warn" : ""}`} aria-label="Rekomendasi">
      <div className="decision-main">
        <h2>{best ? `Rekomendasi: ${best.name}` : "Rekomendasi: menghitung"}</h2>
        <p>{best ? `Skenario ${scenario.toLowerCase()}${edited ? " dengan perubahan" : ""}. ${recommendation} Biaya ${rupiah(best.ub * rate)} per tahun, termurah dari tiga strategi.` : "Menghitung…"}</p>
        <div className="segmented" role="group" aria-label="Skenario asumsi">{SCENARIOS.map((item) => <button key={item} className={scenario === item ? "selected" : ""} aria-pressed={scenario === item} onClick={() => { setScenario(item); setCosts({}); }}>{item}</button>)}</div>
      </div>
      <div className="decision-stats">
        <div className="decision-stat"><span className="label">Hemat dibanding reaktif</span><strong className={selected && selected.savings_vs_reactive < 0 ? "negative" : ""}>{selected ? rupiah(selected.savings_vs_reactive * rate) : "—"}</strong><small>per tahun, ROI {percent(selected?.roi_vs_reactive_percent ?? null)}</small></div>
        <div className="decision-stat"><span className="label">Hemat dibanding preventif</span><strong className={selected && selected.savings_vs_preventive < 0 ? "negative" : ""}>{selected ? rupiah(selected.savings_vs_preventive * rate) : "—"}</strong><small>per tahun, ROI {percent(selected?.roi_vs_preventive_percent ?? null)}</small></div>
        <div className="decision-stat"><span className="label">Asumsi paling menentukan</span><strong className="text-stat">{sensitivity[0]?.label ?? "—"}</strong><small>{sensitivity[0] ? `menggeser penghematan hingga ${rupiah(sensitivity[0].range)}` : "—"}</small></div>
      </div>
    </section>

    <div className="roi-assumptions">
      <Panel title="Asumsi biaya" subtitle="Nilai tabel asumsi laporan. Ubah untuk mencoba kondisi lain.">
        <div className="roi-form-grid five">{fields.map(({ key, label, step, suffix }) => {
          const base = c?.[key];
          const shown = costs[key] ?? (base == null ? "" : Number(base.toFixed(2)));
          return <label className={`roi-field ${key in costs ? "edited" : ""}`} key={key}><span>{label}</span><div className="roi-input"><input type="number" min="0" step={step} value={shown} onChange={(event) => updateCost(key, event.target.value)} /><small>{suffix}</small></div></label>;
        })}</div>
        <div className="detection-basis">
          <span>Kegagalan resmi terdeteksi <strong>{data ? `${formatNumber(data.detection_basis.official_recall * 100, 0)}%` : "—"}</strong></span>
          <span>Alarm Kritis tanpa kegagalan resmi <strong>{data ? `${formatNumber(data.detection_basis.false_red_alarms_per_week, 2)}/minggu` : "—"}</strong></span>
        </div>
        <p className="muted-footnote">Kinerja deteksi dari validasi walk-forward. Angka rupiah adalah ilustrasi, bukan biaya operasional aktual.</p>
      </Panel>
    </div>

    <div className="roi-pair">
      <Panel title="Dari mana biaya tiap strategi" subtitle={`Rincian biaya per tahun, skenario ${scenario.toLowerCase()}${busy ? ", menghitung…" : ""}`}>
        <div className="chart-tall"><ResponsiveContainer width="100%" height="100%"><BarChart data={breakdown} margin={{ top: 12, right: 8, bottom: 6, left: 4 }} barCategoryGap="28%">
          <CartesianGrid stroke={chartTheme.grid} vertical={false} />
          <XAxis dataKey="name" axisLine={{ stroke: chartTheme.axis }} tickLine={false} height={46} tick={({ x, y, payload }) => { const row = breakdown.find((r) => r.name === payload.value); return <g transform={`translate(${x},${y})`}><text dy={16} textAnchor="middle" fill={chartTheme.label} fontSize={13} fontWeight={700}>{payload.value}</text><text dy={34} textAnchor="middle" fill={chartTheme.tick} fontSize={12}>{row ? rupiah(row.total) : ""}</text></g>; }} />
          <YAxis tick={{ fill: chartTheme.tick, fontSize: 12 }} axisLine={false} tickLine={false} width={56} tickFormatter={(v: number) => rupiahShort(v)} />
          <Tooltip cursor={{ fill: chartTheme.cursorFill }} contentStyle={chartTheme.tooltip} labelStyle={chartTheme.tooltipLabel} itemStyle={chartTheme.tooltipItem} formatter={(value, name) => [rupiah(Number(value)), String(name)]} />
          {usedComponents.map(({ key, label, color }, index) => <Bar isAnimationActive={false} key={key} dataKey={key} name={label} stackId="cost" fill={token(color)} radius={index === usedComponents.length - 1 ? [8, 8, 0, 0] : 0} maxBarSize={110} />)}
        </BarChart></ResponsiveContainer></div>
        <div className="legend-chips">{usedComponents.map(({ key, label, color }) => <span className="legend-chip" key={key}><i style={{ background: cssVar(color) }} />{label}</span>)}</div>
        <p className="muted-footnote">Biaya reaktif didominasi downtime: {c ? `${formatNumber(c.downtime_jam_per_kegagalan, 1)} jam × ${rupiah(c.biaya_downtime_per_jam * rate)}/jam per kegagalan` : "—"}. Prediktif membayar perbaikan terencana, inspeksi alarm, dan biaya sistem, tetapi menghindari downtime.</p>
      </Panel>

      <Panel title="Apakah rekomendasi berubah antar skenario?" subtitle="Biaya per tahun di tiga skenario tabel asumsi, tanpa perubahan input">
        <div className="chart-medium"><ResponsiveContainer width="100%" height="100%"><BarChart data={scenarioChart} margin={{ top: 10, right: 8, bottom: 4, left: 4 }} barCategoryGap="22%" barGap={3}>
          <CartesianGrid stroke={chartTheme.grid} vertical={false} />
          <XAxis dataKey="name" axisLine={{ stroke: chartTheme.axis }} tickLine={false} tick={({ x, y, payload }) => <text x={x} y={y + 16} textAnchor="middle" fill={payload.value === scenario ? chartTheme.label : chartTheme.tick} fontSize={13} fontWeight={payload.value === scenario ? 700 : 500}>{payload.value}{payload.value === scenario ? " (dipilih)" : ""}</text>} />
          <YAxis tick={{ fill: chartTheme.tick, fontSize: 12 }} axisLine={false} tickLine={false} width={56} tickFormatter={(v: number) => rupiahShort(v)} />
          <Tooltip cursor={{ fill: chartTheme.cursorFill }} contentStyle={chartTheme.tooltip} labelStyle={chartTheme.tooltipLabel} itemStyle={chartTheme.tooltipItem} formatter={(value, name) => [rupiah(Number(value)), String(name)]} />
          {STRATEGIES.map((s) => <Bar isAnimationActive={false} key={s} dataKey={s} fill={token(STRATEGY_TOKENS[s])} radius={[6, 6, 0, 0]} maxBarSize={34}>{scenarioChart.map((row) => <Cell key={row.name} fillOpacity={row.name === scenario ? 1 : 0.4} />)}</Bar>)}
        </BarChart></ResponsiveContainer></div>
        <div className="legend-chips">{STRATEGIES.map((s) => <span className="legend-chip" key={s}><i style={{ background: cssVar(STRATEGY_TOKENS[s]) }} />{s}</span>)}</div>
        <p className="muted-footnote">{data ? data.scenarios.map((row) => {
          const winner = STRATEGIES.reduce((a, b) => row.annual_costs[a] <= row.annual_costs[b] ? a : b);
          return `${row.name}: ${winner.toLowerCase()} termurah`;
        }).join("; ") : ""}. Grafik ini memakai nilai tabel asumsi tanpa perubahan input.</p>
      </Panel>
    </div>

    <div className="roi-pair">
      <Panel title="Biaya kumulatif selama replay" subtitle={replay ? `${formatNumber(replay.days, 0)} hari sampai ${formatTimestamp(cursor)}, ${replay.failures} kegagalan resmi, ${replay.inspections} alarm Kritis lain` : "Memuat"}>
        <div className="chart-medium"><ResponsiveContainer width="100%" height="100%"><LineChart data={replay?.series ?? []} margin={{ top: 10, right: 12, bottom: 4, left: 4 }}>
          <CartesianGrid stroke={chartTheme.grid} vertical={false} />
          <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} scale="time" tickFormatter={(t: number) => new Date(t).toLocaleDateString("id-ID", { day: "2-digit", month: "short" })} tick={{ fill: chartTheme.tick, fontSize: 12 }} axisLine={{ stroke: chartTheme.axis }} tickLine={false} minTickGap={40} />
          <YAxis tick={{ fill: chartTheme.tick, fontSize: 12 }} axisLine={false} tickLine={false} width={56} tickFormatter={(v: number) => rupiahShort(v)} />
          <Tooltip contentStyle={chartTheme.tooltip} labelStyle={chartTheme.tooltipLabel} itemStyle={chartTheme.tooltipItem} labelFormatter={(t) => new Date(Number(t)).toLocaleDateString("id-ID", { dateStyle: "medium" })} formatter={(value, name) => [rupiah(Number(value)), String(name)]} />
          {STRATEGIES.map((s) => <Line key={s} type="stepAfter" dataKey={s} stroke={token(STRATEGY_TOKENS[s])} strokeWidth={2.4} dot={false} isAnimationActive={false} />)}
        </LineChart></ResponsiveContainer></div>
        <div className="legend-chips">{STRATEGIES.map((s) => <span className="legend-chip" key={s}><i style={{ background: cssVar(STRATEGY_TOKENS[s]) }} />{s} <strong>{replay ? rupiah(replay.totals[s]) : "—"}</strong></span>)}</div>
        <p className="muted-footnote">Setiap lonjakan adalah satu kegagalan resmi. Garis prediktif naik pelan karena hanya membayar perbaikan terencana, inspeksi, dan biaya sistem.</p>
      </Panel>

      <Panel title="Sensitivitas" subtitle={`Perubahan penghematan dibanding ${comparison.toLowerCase()} jika satu asumsi diganti ke batas rendah atau tinggi`} action={<div className="segmented" role="group" aria-label="Pembanding">{(["Reaktif", "Preventif"] as const).map((item) => <button key={item} className={comparison === item ? "selected" : ""} aria-pressed={comparison === item} onClick={() => setComparison(item)}>{item}</button>)}</div>}>
        {sensitivity.length ? <>
          <div className="chart-medium"><ResponsiveContainer width="100%" height="100%"><BarChart data={sensitivity} layout="vertical" margin={{ top: 4, right: 12, bottom: 4, left: 0 }} barGap={3}>
            <CartesianGrid stroke={chartTheme.grid} horizontal={false} />
            <XAxis type="number" domain={[-sensitivityLimit, sensitivityLimit]} ticks={[-sensitivityLimit, -sensitivityLimit / 2, 0, sensitivityLimit / 2, sensitivityLimit]} tick={{ fill: chartTheme.tick, fontSize: 12 }} tickFormatter={(v: number) => rupiahShort(v, true)} axisLine={{ stroke: chartTheme.axis }} tickLine={false} />
            <YAxis type="category" dataKey="label" width={170} tick={{ fill: chartTheme.label, fontSize: 12.5 }} axisLine={false} tickLine={false} />
            <ReferenceLine x={0} stroke={chartTheme.axis} />
            <Tooltip cursor={{ fill: chartTheme.cursorFill }} contentStyle={chartTheme.tooltip} labelStyle={chartTheme.tooltipLabel} itemStyle={chartTheme.tooltipItem} formatter={(value, name, item) => { const row = item.payload as (typeof sensitivity)[number]; const assumption = name === "Batas rendah" ? row.lowAssumption : row.highAssumption; const suffix = fields.find((field) => field.key === row.parameter)?.suffix ?? ""; return [`${rupiahShort(Number(value), true)} (nilai ${formatNumber(assumption, 2)} ${suffix})`, String(name)]; }} />
            <Legend verticalAlign="bottom" iconType="square" wrapperStyle={{ fontSize: 12.5, color: chartTheme.tick, paddingTop: 8 }} />
            <Bar isAnimationActive={false} dataKey="low" name="Batas rendah" fill={token("--color-series-preventif")} radius={3} barSize={10} />
            <Bar isAnimationActive={false} dataKey="high" name="Batas tinggi" fill={token("--color-accent")} radius={3} barSize={10} />
          </BarChart></ResponsiveContainer></div>
          <p className="muted-footnote">Ke kanan berarti penghematan bertambah. Asumsi lain tetap pada skenario {scenario.toLowerCase()}.</p>
        </> : <div className="empty-state"><strong>Tidak ada perubahan</strong><p>Semua asumsi sudah sama dengan batas skenario.</p></div>}
      </Panel>
    </div>

    <div className="roi-breakeven">
      <Panel title="Titik impas" subtitle="Nilai saat prediktif sama mahal dengan reaktif">
        <div className="break-even-list horizontal">{data?.break_even.map((item) => {
          const isCount = item.parameter === "kegagalan_per_unit_tahun";
          const unit = item.parameter === "biaya_sistem" ? "/tahun" : "";
          return <div className="break-even-row" key={item.parameter}>
            <span>{parameterLabels[item.parameter] ?? item.parameter}</span>
            {item.titik_impas == null
              ? <strong className="text">{item.keterangan === "selalu_negatif" ? "Prediktif selalu lebih mahal" : "Prediktif tetap lebih hemat berapa pun nilainya"}</strong>
              : <><strong>{isCount ? `${formatNumber(item.titik_impas, 2)} kegagalan/tahun` : `${rupiah(item.titik_impas * rate)}${unit}`}</strong>
                <small>Sekarang {isCount ? formatNumber(item.nilai_sekarang, 2) : `${rupiah(item.nilai_sekarang * rate)}${unit}`}. {isCount ? `Prediktif tetap hemat selama kegagalan di atas ${formatNumber(item.titik_impas, 2)} per tahun` : `Aman sampai ${formatNumber(item.titik_impas / Math.max(item.nilai_sekarang, 1e-9), 0)}× nilai sekarang`}</small></>}
          </div>;
        })}</div>
      </Panel>
    </div>

    <Panel className="roi-log-panel" title="Rincian biaya per alarm Kritis" subtitle="Kategori dari label historis 16 kejadian. Hanya episode pertama tiap kegagalan resmi dihitung sebagai kegagalan.">
      {replay && <>
        <ReplayTotals totals={replay.totals} days={replay.days} />
        <div className="table-wrap"><table className="data-table"><thead><tr><th>Kritis mulai</th><th>Kategori</th><th>Durasi</th><th className="right">Reaktif</th><th className="right">Preventif</th><th className="right">Prediktif</th></tr></thead><tbody>
          {(showAllLog ? replay.rows : replay.rows.slice(0, 6)).map(({ alarm, kind, cost }) => <tr key={alarm.id}>
            <td><strong>{formatTimestamp(alarm.red_started_at ?? alarm.started_at)}</strong><small>Pemicu {alarm.trigger ?? "—"}</small></td>
            <td><span className={`category-tag category-${kind}`}>{KIND_LABEL[kind]}</span>{alarm.event_ids.length > 0 && <small>{alarm.event_ids.join(", ")}</small>}</td>
            <td>{formatNumber(alarm.duration_minutes, 0)} menit</td>
            {STRATEGIES.map((strategy) => <td className="right" key={strategy}><strong>{cost[strategy] === 0 ? "—" : rupiah(cost[strategy] * rate)}</strong></td>)}
          </tr>)}
          {!replay.rows.length && <tr><td colSpan={6}><div className="empty-state"><strong>Belum ada alarm Kritis</strong><p>Putar replay sampai status mencapai Kritis.</p></div></td></tr>}
        </tbody></table></div>
        {replay.rows.length > 6 && <button className="button button-outline log-toggle" onClick={() => setShowAllLog(!showAllLog)}>{showAllLog ? "Tampilkan 6 terbaru" : `Tampilkan semua (${replay.rows.length})`}</button>}
      </>}
    </Panel>
  </>;
}
