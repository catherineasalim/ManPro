// Satu sumber bahasa untuk status, tahap RUL, kategori alarm, dan sinyal sensor.
// Nilai dari backend (Hijau/Kuning/Merah/Abu-abu, Failure/Normal, dst.) tetap dipakai sebagai kunci;
// yang ditampilkan ke pengguna selalu label di sini.
import type { AlarmRecord, LoadMode, NormalRange, NotificationRecord, Status } from "../types/api";
import { formatNumber } from "./utils";

export const STATUS_LABEL: Record<Status, string> = { Hijau: "Aman", Kuning: "Perhatian", Merah: "Kritis", "Abu-abu": "Data kosong" };

export const STATUS_ACTION: Record<Status, string> = {
  Hijau: "Tidak ada alarm. Kompresor bekerja normal.",
  Kuning: "Pola sensor tidak biasa. Pantau dan cek fisik pada jadwal berikutnya.",
  Merah: "Pola kegagalan terdeteksi. Jadwalkan perbaikan terencana sekarang.",
  "Abu-abu": "Data sensor tidak cukup untuk menyimpulkan kondisi mesin.",
};

// Arti tiap status untuk halaman penjelasan.
export const STATUS_MEANING: Record<Status, string> = {
  Hijau: "Tidak ada alarm.",
  Kuning: "IsolationForest melihat pola tidak biasa. Pantau, tanpa notifikasi.",
  Merah: "Model terkalibrasi menyatakan pola kegagalan (atau aturan cold start di April). Notifikasi dikirim.",
  "Abu-abu": "Data sensor tidak cukup untuk dinilai.",
};

export const statusClass = (status: Status) => status.replace("-", "").toLowerCase();

// Tahap RUL dari backend: Failure, Critical, Warning, Normal.
export const RUL_STAGES = [
  { key: "Failure", label: "Gagal", note: "Pola kegagalan sedang berlangsung", range: "0 jam", bar: "red" },
  { key: "Critical", label: "Darurat", note: "Perlu inspeksi segera", range: "6 jam atau kurang", bar: "coral" },
  { key: "Warning", label: "Waspada", note: "Jadwalkan evaluasi kondisi", range: "6 sampai 24 jam", bar: "amber" },
  { key: "Normal", label: "Normal", note: "Di luar jendela peringatan", range: "lebih dari 24 jam", bar: "mint" },
] as const;
export const rulStageLabel = (stage?: string | null) => RUL_STAGES.find((item) => item.key === stage)?.label ?? "Tidak tersedia";

// Perkiraan RUL dibulatkan: angka model hanya punya beberapa nilai tetap, jadi desimal jam memberi kesan presisi palsu.
export function rulApprox(hours: number | null | undefined) {
  if (hours == null) return null;
  if (hours <= 0) return "Gagal sekarang";
  if (hours < 24) return `sekitar ${Math.max(1, Math.round(hours))} jam`;
  return `sekitar ${Math.round(hours / 24)} hari`;
}
export function rulRange(lower?: number | null, upper?: number | null) {
  if (lower == null || upper == null) return null;
  return `${formatNumber(lower, 0)} sampai ${formatNumber(upper, 0)} jam`;
}

export type AlarmCategory = NonNullable<AlarmRecord["category"]>;
export const CATEGORY_CLASS: Record<AlarmCategory, string> = { "Kegagalan resmi": "official", "Kejadian kecil": "minor", "Alarm palsu": "false" };

export const SIGNAL_LABEL: Record<string, string> = { TP2: "Tekanan intake (TP2)", TP3: "Tekanan discharge (TP3)", Oil_temperature: "Suhu oli", Motor_current: "Arus motor", H1: "Tekanan H1" };
export const SIGNAL_SHORT: Record<string, string> = { TP2: "TP2", TP3: "TP3", Oil_temperature: "Suhu oli", Motor_current: "Arus motor", H1: "H1" };
export const SIGNAL_UNIT: Record<string, string> = { TP2: "bar", TP3: "bar", Oil_temperature: "°C", Motor_current: "A", H1: "bar" };

// Mode beban dari sinyal COMP (rata-rata per menit). Sama dengan backend/app/services/normal_ranges.py.
export function loadMode(comp: number | boolean | null | undefined): LoadMode | "peralihan" | null {
  if (comp == null) return null;
  const value = Number(comp);
  if (value <= 0.05) return "berbeban";
  if (value >= 0.95) return "tanpa_beban";
  return "peralihan";
}
export const LOAD_LABEL: Record<string, string> = { berbeban: "berbeban", tanpa_beban: "tanpa beban", peralihan: "sedang beralih beban" };

export function findRange(ranges: NormalRange[], signal: string, mode: ReturnType<typeof loadMode>) {
  const single = ranges.find((item) => item.signal === signal && item.mode === "semua");
  if (single) return single;
  return ranges.find((item) => item.signal === signal && item.mode === mode) ?? null;
}

// Status kirim yang dilihat pemantau. Detail konfigurasi ada di README.
export const DELIVERY_LABEL: Record<NotificationRecord["delivery"], string> = {
  Simulasi: "Simulasi (demo)",
  "Belum dikirim": "Menunggu",
  "Belum dikonfigurasi": "Email nonaktif (demo)",
  Mengirim: "Mengirim",
  Terkirim: "Terkirim",
  Gagal: "Gagal",
};

export function formatDuration(minutes: number) {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} menit`;
  const days = Math.floor(total / 1440), hours = Math.floor((total % 1440) / 60), mins = total % 60;
  if (days > 0) return hours ? `${days} hari ${hours} jam` : `${days} hari`;
  return mins ? `${hours} jam ${mins} menit` : `${hours} jam`;
}

export const timeOnly = (value: string) => new Date(value).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
