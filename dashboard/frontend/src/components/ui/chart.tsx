import type { ReactNode } from "react";
import { ResponsiveContainer, Tooltip } from "recharts";
import { cn } from "../../lib/utils";
import { token } from "../../lib/tokens";

export function ChartContainer({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("chart-container", className)}><ResponsiveContainer width="100%" height="100%">{children as never}</ResponsiveContainer></div>;
}

export function ChartTooltip({ formatter, labelFormatter }: {
  formatter?: (value: number, name: string) => [string, string];
  labelFormatter?: (label: string) => string;
}) {
  return <Tooltip contentStyle={{ background: token("--color-glass-strong"), border: `1px solid ${token("--color-glass-edge")}`, borderRadius: 14, color: token("--color-ink"), fontSize: 13 }} itemStyle={{ color: token("--color-ink") }} labelStyle={{ color: token("--color-muted"), marginBottom: 8 }} formatter={formatter} labelFormatter={labelFormatter} />;
}
