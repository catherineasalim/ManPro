import { lazy, Suspense, useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { Activity, AlertTriangle, BellRing, CalendarClock, ChartNoAxesCombined, ChevronLeft, ChevronRight, Gauge, LayoutDashboard, Menu, Pause, Play, ShieldAlert, Siren, X } from "lucide-react";
import { api } from "../lib/api";
import { formatTimestamp, localInputValue, localTimestamp } from "../lib/utils";
import { useReplay } from "./ReplayContext";

const OverviewPage = lazy(() => import("../features/overview/OverviewPage").then((module) => ({ default: module.OverviewPage })));
const TelemetryPage = lazy(() => import("../features/telemetry/TelemetryPage").then((module) => ({ default: module.TelemetryPage })));
const AnomalyPage = lazy(() => import("../features/anomaly/AnomalyPage").then((module) => ({ default: module.AnomalyPage })));
const RulPage = lazy(() => import("../features/rul/RulPage").then((module) => ({ default: module.RulPage })));
const NotificationsPage = lazy(() => import("../features/notifications/NotificationsPage").then((module) => ({ default: module.NotificationsPage })));
const IncidentLogPage = lazy(() => import("../features/incident-log/IncidentLogPage").then((module) => ({ default: module.IncidentLogPage })));
const RoiPage = lazy(() => import("../features/roi/RoiPage").then((module) => ({ default: module.RoiPage })));

// Navigasi dikelompokkan menurut pekerjaan pengguna: memantau kondisi, menindaklanjuti alarm, menilai biaya.
const navigation = [
  {
    group: "Pemantauan",
    items: [
      { to: "/", label: "Ringkasan mesin", icon: LayoutDashboard, end: true },
      { to: "/telemetri", label: "Telemetri", icon: Activity },
      { to: "/anomali", label: "Deteksi anomali", icon: ShieldAlert },
      { to: "/rul", label: "Sisa umur (RUL)", icon: Gauge },
    ],
  },
  {
    group: "Tindak lanjut",
    items: [
      { to: "/notifikasi", label: "Notifikasi", icon: BellRing },
      { to: "/insiden", label: "Log insiden", icon: Siren },
    ],
  },
  {
    group: "Analisis",
    items: [{ to: "/roi", label: "Biaya & ROI", icon: ChartNoAxesCombined }],
  },
];

function Sidebar({ open, onClose, apiReady }: { open: boolean; onClose: () => void; apiReady: boolean | null }) {
  const { metadata } = useReplay();
  const range = metadata
    ? `${new Date(metadata.start).toLocaleDateString("id-ID", { month: "short" })} sampai ${new Date(metadata.end).toLocaleDateString("id-ID", { month: "short", year: "numeric" })}`
    : "memuat";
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
            {items.map(({ to, label, icon: Icon, end }) => <li key={to}>
              <NavLink to={to} end={end} onClick={onClose} className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
                <Icon size={17} strokeWidth={1.8} /><span>{label}</span>
              </NavLink>
            </li>)}
          </ul>
        </div>)}
      </nav>
      <dl className="sidebar-facts">
        <div><dt>Sumber data</dt><dd>Replay historis, {range}</dd></div>
        <div><dt>Server</dt><dd className={apiReady ? "ok" : apiReady === false ? "down" : ""}><span className="status-dot" />{apiReady ? "Terhubung" : apiReady === false ? "Tidak terhubung" : "Memeriksa…"}</dd></div>
      </dl>
    </aside>
  </>;
}

const SPEEDS = [1, 10, 60, 200, 300, 500, 1000];

function ReplayControls() {
  const { metadata, cursor, playing, speed, setCursor, setPlaying, setSpeed, current } = useReplay();
  const [showPicker, setShowPicker] = useState(false);
  const dateValue = cursor ? localInputValue(new Date(cursor)) : "";
  const setDate = (value: string) => { if (value) setCursor(`${value}:00`); };
  const jump = (amount: number) => {
    if (!cursor || !metadata) return;
    const next = new Date(new Date(cursor).getTime() + amount * 60_000);
    const start = new Date(metadata.start), end = new Date(metadata.end);
    setCursor(localTimestamp(new Date(Math.min(Math.max(next.getTime(), start.getTime()), end.getTime()))));
  };
  return <div className="replay">
    <div className="replay-group" role="group" aria-label="Kontrol replay">
      <button className="replay-play" onClick={() => setPlaying(!playing)} aria-label={playing ? "Jeda replay" : "Putar replay"}>{playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}</button>
      <button className="replay-step" onClick={() => jump(-1)} aria-label="Mundur satu menit"><ChevronLeft size={16} /></button>
      <button className="replay-step" onClick={() => jump(1)} aria-label="Maju satu menit"><ChevronRight size={16} /></button>
      <button className="replay-time" onClick={() => setShowPicker(!showPicker)} aria-label="Pilih waktu replay" aria-expanded={showPicker}>
        <CalendarClock size={15} /><span>{formatTimestamp(current?.timestamp ?? cursor, { year: "numeric" })}</span>
      </button>
      <label className="replay-speed"><span className="sr-only">Kecepatan replay</span>
        <select value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>{SPEEDS.map((value) => <option key={value} value={value}>{value}× </option>)}</select>
      </label>
    </div>
    {showPicker && <div className="replay-popover">
      <label>Waktu replay<input type="datetime-local" value={dateValue} min={metadata ? localInputValue(new Date(metadata.start)) : undefined} max={metadata ? localInputValue(new Date(metadata.end)) : undefined} onChange={(event) => setDate(event.target.value)} /></label>
      <button className="button button-primary button-small" onClick={() => setShowPicker(false)}>Selesai</button>
    </div>}
  </div>;
}

function AppShell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [apiReady, setApiReady] = useState<boolean | null>(null);
  const { error } = useReplay();
  useEffect(() => { api.health().then((health) => setApiReady(health.data_ready)).catch(() => setApiReady(false)); }, []);
  return <div className="app-shell">
    <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} apiReady={apiReady} />
    <main className="main-area">
      <header className="topbar">
        <button className="icon-button menu-toggle" onClick={() => setMenuOpen(true)} aria-label="Buka menu"><Menu size={19} /></button>
        <ReplayControls />
        <span className="simulation-note">Simulasi replay data historis, bukan sensor real-time</span>
      </header>
      {(error || apiReady === false) && <div className="error-banner"><AlertTriangle size={17} /><span>{error ?? "Server belum siap. Jalankan backend FastAPI sesuai README dashboard."}</span></div>}
      <div className="page-content">
        <Suspense fallback={<div className="loading-state"><span className="loader-dot" />Memuat halaman…</div>}>
          <Routes>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/telemetri" element={<TelemetryPage />} />
            <Route path="/anomali" element={<AnomalyPage />} />
            <Route path="/rul" element={<RulPage />} />
            <Route path="/notifikasi" element={<NotificationsPage />} />
            <Route path="/insiden" element={<IncidentLogPage />} />
            <Route path="/roi" element={<RoiPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </div>
    </main>
  </div>;
}

export default function App() { return <AppShell />; }
