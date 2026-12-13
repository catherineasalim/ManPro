// Grafik SVG (Recharts) memakai warna yang sama dengan CSS: nilainya dibaca dari token di src/tokens.css,
// jadi hanya ada satu sumber warna untuk seluruh dashboard.
const cache = new Map<string, string>();

export function token(name: string): string {
  const cached = cache.get(name);
  if (cached) return cached;
  if (typeof document === "undefined") return "currentColor";
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (value) cache.set(name, value);
  return value || "currentColor";
}

// Dipakai di atribut style (legend, chip): browser menyelesaikan var() sendiri.
export const cssVar = (name: string) => `var(${name})`;
