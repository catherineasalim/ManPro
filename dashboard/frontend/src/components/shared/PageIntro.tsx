import type { ReactNode } from "react";

// Judul halaman (satu-satunya h1) dan satu kalimat penjelas. `eyebrow` dibiarkan untuk kompatibilitas, tidak ditampilkan.
export function PageIntro({ title, description, actions }: { eyebrow?: string; title: string; description: ReactNode; actions?: ReactNode }) {
  return <header className="page-intro"><div><h1>{title}</h1><p>{description}</p></div>{actions && <div className="page-actions">{actions}</div>}</header>;
}
