import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "../lib/api";
import { localTimestamp } from "../lib/utils";
import type { AlarmRecord, Frame, NormalRange, ReplayMetadata } from "../types/api";

interface ReplayContextValue {
  metadata: ReplayMetadata | null;
  current: Frame | null;
  cursor: string | null;
  playing: boolean;
  speed: number;
  loading: boolean;
  error: string | null;
  // Semua episode alarm sepanjang data (dimuat sekali) untuk garis waktu dan lompat ke alarm.
  allAlarms: AlarmRecord[];
  normalRanges: NormalRange[];
  setCursor: (value: string) => void;
  setPlaying: (value: boolean) => void;
  setSpeed: (value: number) => void;
  jumpToAlarm: (direction: "next" | "prev") => void;
}

const ReplayContext = createContext<ReplayContextValue | null>(null);

export function ReplayProvider({ children }: { children: ReactNode }) {
  const [metadata, setMetadata] = useState<ReplayMetadata | null>(null);
  const [cursor, setCursorState] = useState<string | null>(null);
  const [current, setCurrent] = useState<Frame | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [allAlarms, setAllAlarms] = useState<AlarmRecord[]>([]);
  const [normalRanges, setNormalRanges] = useState<NormalRange[]>([]);

  useEffect(() => {
    let alive = true;
    api.metadata().then((info) => {
      if (!alive) return;
      setMetadata(info);
      setCursorState(info.start);
      setLoading(false);
      api.alarms(info.end, 1000).then((items) => { if (alive) setAllAlarms(items); }).catch(() => undefined);
    }).catch((err: Error) => {
      if (alive) { setError(err.message); setLoading(false); }
    });
    api.normalRanges().then((result) => { if (alive) setNormalRanges(result.ranges); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);

  const setCursor = useCallback((value: string) => setCursorState(value), []);

  const jumpToAlarm = useCallback((direction: "next" | "prev") => {
    if (!cursor || !allAlarms.length) return;
    const now = new Date(cursor).getTime();
    const starts = allAlarms.map((alarm) => alarm.started_at).sort();
    const target = direction === "next"
      ? starts.find((value) => new Date(value).getTime() > now)
      : [...starts].reverse().find((value) => new Date(value).getTime() < now - 60_000);
    if (target) setCursorState(localTimestamp(new Date(target)));
  }, [allAlarms, cursor]);

  useEffect(() => {
    if (!cursor || !metadata) return;
    let alive = true;
    api.frame(cursor).then((value) => { if (alive) setCurrent(value); }).catch((err: Error) => { if (alive) setError(err.message); });
    return () => { alive = false; };
  }, [cursor, metadata]);

  useEffect(() => {
    if (!playing || !cursor || !metadata) return;
    const timer = window.setInterval(() => {
      const currentTime = new Date(cursor);
      const next = new Date(currentTime.getTime() + speed * 60_000);
      const max = new Date(metadata.end);
      const reachedEnd = next >= max;
      const through = reachedEnd ? max : next;
      if (through > currentTime) {
        api.dispatchNotifications(localTimestamp(currentTime), localTimestamp(through))
          .catch((err: Error) => setError(err.message));
      }
      setCursorState(localTimestamp(through));
      // Di akhir data replay berhenti; tidak diulang dari awal secara diam-diam.
      if (reachedEnd) setPlaying(false);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [playing, cursor, metadata, speed]);

  const value = useMemo(() => ({ metadata, current, cursor, playing, speed, loading, error, allAlarms, normalRanges, setCursor, setPlaying, setSpeed, jumpToAlarm }),
    [metadata, current, cursor, playing, speed, loading, error, allAlarms, normalRanges, setCursor, jumpToAlarm]);
  return <ReplayContext.Provider value={value}>{children}</ReplayContext.Provider>;
}

export function useReplay() {
  const value = useContext(ReplayContext);
  if (!value) throw new Error("useReplay harus digunakan di dalam ReplayProvider.");
  return value;
}
