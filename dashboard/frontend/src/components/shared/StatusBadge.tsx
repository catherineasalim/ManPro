import type { Status } from "../../types/api";
import { STATUS_LABEL, statusClass } from "../../lib/status";

export function StatusBadge({ status, large = false }: { status: Status; large?: boolean }) {
  return <span className={`status-badge status-${statusClass(status)} ${large ? "status-large" : ""}`}><span className="status-dot" />{STATUS_LABEL[status] ?? status}</span>;
}
