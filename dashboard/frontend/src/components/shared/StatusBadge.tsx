import type { Status } from "../../types/api";

const labels: Record<Status, string> = { Hijau: "Aman", Kuning: "Perhatian", Merah: "Kritis", "Abu-abu": "Data kosong" };
export function StatusBadge({ status, large = false }: { status: Status; large?: boolean }) {
  return <span className={`status-badge status-${status.replace("-", "").toLowerCase()} ${large ? "status-large" : ""}`}><span className="status-dot" />{labels[status] ?? status}</span>;
}
