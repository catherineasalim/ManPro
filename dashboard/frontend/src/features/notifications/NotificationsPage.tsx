import { useEffect, useMemo, useState } from "react";
import { BellRing, Mail, MessageCircle } from "lucide-react";
import { useReplay } from "../../app/ReplayContext";
import { PageIntro } from "../../components/shared/PageIntro";
import { Panel } from "../../components/shared/Panel";
import { api } from "../../lib/api";
import { formatTimestamp } from "../../lib/utils";
import type { NotificationRecord } from "../../types/api";

const deliveryClass = (delivery: NotificationRecord["delivery"]) =>
  delivery === "Terkirim" ? "sent" : delivery === "Gagal" ? "failed" : delivery === "Simulasi" ? "" : "pending";

// Satu kenaikan ke Merah menghasilkan satu pesan per kanal; ditampilkan sebagai satu baris dengan status tiap kanal.
function groupByEvent(messages: NotificationRecord[]) {
  const groups = new Map<string, NotificationRecord[]>();
  for (const message of messages) groups.set(message.timestamp, [...(groups.get(message.timestamp) ?? []), message]);
  return [...groups.entries()].map(([timestamp, items]) => {
    const lines = items[0].message.split("\n").map((line) => line.trim()).filter(Boolean);
    const field = (name: string) => lines.find((line) => line.startsWith(`${name}:`))?.slice(name.length + 1).trim();
    return { timestamp, items, trigger: field("Pemicu"), sensors: field("Sensor"), message: items[0].message };
  }).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
}

export function NotificationsPage() {
  const { cursor } = useReplay();
  const [messages, setMessages] = useState<NotificationRecord[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!cursor) return;
    api.notifications(cursor).then(setMessages).catch((err: Error) => setError(err.message));
  }, [cursor]);

  const events = useMemo(() => groupByEvent(messages), [messages]);

  return <>
    <PageIntro title="Notifikasi" description="Pesan dikirim hanya saat status naik ke Merah. Kuning cukup tampil di dashboard." />
    <div className="notice-strip"><BellRing size={17} /><span>Email dikirim lewat Mailtrap saat replay melewati status Merah; isi MAILTRAP_API_KEY di dashboard/backend/.env untuk mengaktifkannya. WhatsApp Bot masih simulasi.</span></div>
    <Panel title="Riwayat notifikasi" subtitle={`${events.length} kali status naik ke Merah sampai ${formatTimestamp(cursor)}`}>
      {error && <div className="inline-error">{error}</div>}
      {events.length === 0 ? <div className="empty-state"><div className="empty-icon"><BellRing size={22} /></div><strong>Belum ada notifikasi</strong><p>Putar replay sampai status mencapai Merah.</p></div> : <div className="table-wrap"><table className="data-table notification-table"><thead><tr><th>Status Merah mulai</th><th>Pemicu</th><th>Nilai sensor saat itu</th><th>Pengiriman</th></tr></thead><tbody>
        {events.map((event) => <tr key={event.timestamp}>
          <td><strong>{formatTimestamp(event.timestamp)}</strong><details className="message-details"><summary>Isi pesan</summary><pre>{event.message}</pre></details></td>
          <td>{event.trigger ?? "—"}</td>
          <td className="wrap">{event.sensors?.replace(/_/g, " ") ?? "—"}</td>
          <td><div className="channel-list">{event.items.map((item) => <span key={item.id} className="channel-status">{item.channel === "Email" ? <Mail size={14} /> : <MessageCircle size={14} />}{item.channel === "Email" ? "Email" : "WhatsApp"}<span className={`delivery-tag ${deliveryClass(item.delivery)}`}>{item.delivery}</span></span>)}</div>{event.items.map((item) => item.delivery_error && <small key={item.id} className="delivery-error">{item.delivery_error}</small>)}</td>
        </tr>)}
      </tbody></table></div>}
    </Panel>
  </>;
}
