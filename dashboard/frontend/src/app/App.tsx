import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Activity, AlertTriangle, BellRing, BookOpen, CalendarClock, ChartNoAxesCombined, ChevronLeft, ChevronRight, LayoutDashboard, Menu, Pause, Play, SkipBack, SkipForward, X } from "lucide-react";
import { api } from "../lib/api";
import { STATUS_LABEL } from "../lib/status";
import { formatTimestamp, localInputValue, localTimestamp } from "../lib/utils";
import { useReplay } from "./ReplayContext";

const OverviewPage = lazy(() => import("../features/overview/OverviewPage").then((module) => ({ default: module.OverviewPage })));
const TelemetryPage = lazy(() => import("../features/telemetry/TelemetryPage").then((module) => ({ default: module.TelemetryPage })));
const AnomalyPage = lazy(() => import("../features/anomaly/AnomalyPage").then((module) => ({ default: module.AnomalyPage })));
const RulPage = lazy(() => import("../features/rul/RulPage").then((module) => ({ default: module.RulPage })));
const NotificationsPage = lazy(() => import("../features/notifications/NotificationsPage").then((module) => ({ default: module.NotificationsPage })));
const IncidentLogPage = lazy(() => import("../features/incident-log/IncidentLogPage").then((module) => ({ default: module.IncidentLogPage })));
const RoiPage = lazy(() => import("../features/roi/RoiPage").then((module) => ({ default: module.RoiPage })));
const ModelPage = lazy(() => import("../features/model/ModelPage").then((module) => ({ default: module.ModelPage })));

// Empat tujuan kerja ditambah satu halaman penjelasan model. Halaman lama tetap punya route sendiri dan
// muncul sebagai tab di dalam kelompoknya.
const ALARM_TABS = [{ to: "/insiden", label: "Log insiden" }, { to: "/notifikasi", label: "Notifikasi" }];
const SENSOR_TABS = [{ to: "/telemetri", label: "Telemetri" }, { to: "/anomali", label: "Deteksi anomali" }, { to: "/rul", label: "Sisa umur (RUL)" }];
const navigation = [
  {
    group: "Pemantauan",
    items: [
      { to: "/", label: "Ringkasan", icon: LayoutDashboard, paths: ["/"] },
      { to: "/insiden", label: "Alarm", icon: BellRing, paths: ALARM_TABS.map((tab) => tab.to) },
      { to: "/telemetri", label: "Analisis sensor", icon: Activity, paths: SENSOR_TABS.map((tab) => tab.to) },
    ],
  },
  {
    group: "Analisis",
    items: [
      { to: "/roi", label: "Biaya & ROI", icon: ChartNoAxesCombined, paths: ["/roi"] },
      { to: "/model", label: "Tentang model", icon: BookOpen, paths: ["/model"] },
    ],
  },
];

function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { pathname } = useLocation();
  return <>
    <button className={`sidebar-scrim ${open ? "is-open" : ""}`} onClick={onClose} aria-label="Tutup menu" />
    <aside className={`sidebar ${open ? "sidebar-open" : ""}`}>
      <div className="brand">
        <div className="brand-mark" aria-hidden="true"><Activity size={18} strokeWidth={2.4} /></div>
        <div className="brand-text"><strong>MetroPT</strong><small>Kompresor udara (APU)</small></div>
        <button className="icon-button mobile-close" onClick={onClose} aria-label="Tutup menu"><X size={18} /></button>
      </div>
      <nav className="nav" aria-label="Navigasi utama">
        {navigation.map(({ group, items }) => <div className="nav-group" key={group}>
          <h2 className="nav-group-label">{group}</h2>
          <ul className="nav-list">
            {items.map(({ to, label, icon: Icon, paths }) => {
              const active = paths.includes(pathname);
              return <li key={to}>
                <NavLink to={to} onClick={onClose} className={`nav-link ${active ? "active" : ""}`} aria-current={active ? "page" : undefined}>
                  <Icon size={17} strokeWidth={1.8} /><span>{label}</span>
                </NavLink>
              </li>;
            })}
          </ul>
        </div>)}
      </nav>
    </aside>
  </>;
}

// Satu tik = satu detik. Nilai = menit data yang dilewati per detik.
const SPEEDS = [
  { value: 1, label: "1 menit/detik" },
  { value: 60, label: "1 jam/detik" },
  { value: 1440, label: "1 hari/detik" },
];

function ReplayTimeline() {
  const { metadata, cursor, allAlarms, setCursor } = useReplay();
  const span = useMemo(() => {
    if (!metadata) return null;
    const start = new Date(metadata.start).getTime(), end = new Date(metadata.end).getTime();
    return { start, end, minutes: Math.round((end - start) / 60_000) };
  }, [metadata]);
  if (!span || !cursor) return null;
  const at = (value: string) => ((new Date(value).getTime() - span.start) / (span.end - span.start)) * 100;
  const position = Math.round((new Date(cursor).getTime() - span.start) / 60_000);
  return <div className="replay-timeline">
    <div className="timeline-track" aria-hidden="true">
      {allAlarms.map((alarm) => <i key={alarm.id} className={`timeline-tick ${alarm.highest_status === "Merah" ? "bad" : "warn"}`} style={{ left: `${at(alarm.started_at)}%` }} />)}
      <b className="timeline-cursor" style={{ left: `${at(cursor)}%` }} />
    </div>
    <input className="timeline-input" type="range" min={0} max={span.minutes} step={60} value={position}
      aria-label="Posisi replay" aria-valuetext={formatTimestamp(cursor)}
      onChange={(event) => setCursor(localTimestamp(new Date(span.start + Number(event.target.value) * 60_000)))} />
  </div>;
}

function ReplayControls() {
  const { metadata, cursor, playing, speed, setCursor, setPlaying, setSpeed, current, jumpToAlarm, allAlarms } = useReplay();
  const [showPicker, setShowPicker] = useState(false);
  const dateValue = cursor ? localInputValue(new Date(cursor)) : "";
  const setDate = (value: string) => { if (value) setCursor(`${value}:00`); };
  const atEnd = Boolean(metadata && cursor && new Date(cursor) >= new Date(metadata.end));
  const jump = (amount: number) => {
    if (!cursor || !metadata) return;
    const next = new Date(new Date(cursor).getTime() + amount * 60_000);
    const start = new Date(metadata.start), end = new Date(metadata.end);
    setCursor(localTimestamp(new Date(Math.min(Math.max(next.getTime(), start.getTime()), end.getTime()))));
  };
  const togglePlay = () => {
    // Di akhir data, tombol putar memulai ulang dari awal secara eksplisit.
    if (!playing && atEnd && metadata) setCursor(metadata.start);
    setPlaying(!playing);
  };
  return <div className="replay">
    <div className="replay-group" role="group" aria-label="Kontrol replay">
      <button className="replay-play" onClick={togglePlay} aria-label={playing ? "Jeda replay" : atEnd ? "Putar ulang dari awal" : "Putar replay"}>{playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}</button>
      <button className="replay-step" onClick={() => jumpToAlarm("prev")} disabled={!allAlarms.length} aria-label="Alarm sebelumnya" title="Alarm sebelumnya"><SkipBack size={15} /></button>
      <button className="replay-step" onClick={() => jump(-1)} aria-label="Mundur satu menit" title="Mundur satu menit"><ChevronLeft size={16} /></button>
      <button className="replay-step" onClick={() => jump(1)} aria-label="Maju satu menit" title="Maju satu menit"><ChevronRight size={16} /></button>
      <button className="replay-step" onClick={() => jumpToAlarm("next")} disabled={!allAlarms.length} aria-label="Alarm berikutnya" title="Alarm berikutnya"><SkipForward size={15} /></button>
      <button className="replay-time" onClick={() => setShowPicker(!showPicker)} aria-label="Pilih waktu replay" aria-expanded={showPicker}>
        <CalendarClock size={15} /><span>{formatTimestamp(current?.timestamp ?? cursor, { year: "numeric" })}</span>
      </button>
      <label className="replay-speed"><span className="sr-only">Kecepatan replay</span>
        <select value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>{SPEEDS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select>
      </label>
    </div>
    {showPicker && <div className="replay-popover">
      <label>Waktu replay<input type="datetime-local" value={dateValue} min={metadata ? localInputValue(new Date(metadata.start)) : undefined} max={metadata ? localInputValue(new Date(metadata.end)) : undefined} onChange={(event) => setDate(event.target.value)} /></label>
      <button className="button button-primary button-small" onClick={() => setShowPicker(false)}>Selesai</button>
    </div>}
  </div>;
}

function EndNotice() {
  const { metadata, cursor, playing, current } = useReplay();
  if (!metadata || !cursor || playing || new Date(cursor) < new Date(metadata.end)) return null;
  return <div className="end-banner" role="status">Replay sampai di akhir data ({formatTimestamp(metadata.end)}), status terakhir {current ? STATUS_LABEL[current.status] : "belum dimuat"}. Tekan putar untuk mengulang dari awal.</div>;
}

// Tab di dalam satu tujuan menu. Tiap tab tetap punya route sendiri.
function SectionTabs({ tabs, label, children }: { tabs: { to: string; label: string }[]; label: string; children: ReactNode }) {
  return <>
    <nav className="section-tabs" aria-label={label}>
      {tabs.map((tab) => <NavLink key={tab.to} to={tab.to} end className={({ isActive }) => `section-tab ${isActive ? "active" : ""}`}>{tab.label}</NavLink>)}
    </nav>
    {children}
  </>;
}

function AppShell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [apiReady, setApiReady] = useState<boolean | null>(null);
  const { error } = useReplay();
  useEffect(() => { api.health().then((health) => setApiReady(health.data_ready)).catch(() => setApiReady(false)); }, []);
  const alarmTabs = (page: ReactNode) => <SectionTabs tabs={ALARM_TABS} label="Bagian alarm">{page}</SectionTabs>;
  const sensorTabs = (page: ReactNode) => <SectionTabs tabs={SENSOR_TABS} label="Bagian analisis sensor">{page}</SectionTabs>;
  return <div className="app-shell">
    <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} />
    <main className="main-area">
      <header className="topbar">
        <button className="icon-button menu-toggle" onClick={() => setMenuOpen(true)} aria-label="Buka menu"><Menu size={19} /></button>
        <ReplayControls />
        <ReplayTimeline />
        <span className="simulation-note">Replay data historis, bukan sensor real-time</span>
      </header>
      {(error || apiReady === false) && <div className="error-banner"><AlertTriangle size={17} /><span>{error ?? "Server belum siap. Jalankan backend FastAPI sesuai README dashboard."}</span></div>}
      <div className="page-content">
        <EndNotice />
        <Suspense fallback={<div className="loading-state"><span className="loader-dot" />Memuat halaman…</div>}>
          <Routes>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/insiden" element={alarmTabs(<IncidentLogPage />)} />
            <Route path="/notifikasi" element={alarmTabs(<NotificationsPage />)} />
            <Route path="/telemetri" element={sensorTabs(<TelemetryPage />)} />
            <Route path="/anomali" element={sensorTabs(<AnomalyPage />)} />
            <Route path="/rul" element={sensorTabs(<RulPage />)} />
            <Route path="/roi" element={<RoiPage />} />
            <Route path="/model" element={<ModelPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </div>
    </main>
  </div>;
}

export default function App() { return <AppShell />; }
