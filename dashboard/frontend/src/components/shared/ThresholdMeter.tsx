import { formatNumber } from "../../lib/utils";

// Skor anomali dibaca terhadap ambang bulan berjalan, bukan sebagai persen mentah:
// ambang berganti tiap bulan (Mei 45%, Juni 90%), jadi "50%" saja mudah dikira peluang rusak.
// Bar berskala 0 sampai 2× ambang, penanda di tengah = ambang.
export function ThresholdMeter({ probability, threshold, compact = false }: { probability: number | null | undefined; threshold: number | null | undefined; compact?: boolean }) {
  if (probability == null || !threshold) return <span className="threshold-meter empty">Model belum aktif pada waktu ini</span>;
  const ratio = probability / threshold;
  const above = ratio >= 1;
  return <span className={`threshold-meter ${above ? "above" : "below"} ${compact ? "compact" : ""}`}>
    <strong>{above ? "Di atas ambang" : "Di bawah ambang"}</strong>
    <span className="meter-track" role="img" aria-label={`Skor ${formatNumber(ratio, 2)} kali ambang`}>
      <span className="meter-fill" style={{ transform: `scaleX(${Math.min(ratio / 2, 1)})` }} />
      <span className="meter-mark" />
    </span>
    <small>{formatNumber(ratio, 2)}× ambang</small>
  </span>;
}
