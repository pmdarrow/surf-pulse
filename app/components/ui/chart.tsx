import { useId, type ComponentProps, type ReactNode } from "react";
import { ResponsiveContainer } from "recharts";

import { cn } from "@/lib/utils";

// ChartContainer from shadcn/ui, with the color configuration used by our charts.
export type ChartConfig = Record<string, { label?: ReactNode; color: string }>;

export function ChartContainer({
  className,
  children,
  config,
  ...props
}: ComponentProps<"div"> & {
  children: ComponentProps<typeof ResponsiveContainer>["children"];
  config: ChartConfig;
}) {
  const chartId = `chart-${useId()}`;
  const colors = Object.entries(config).map(([key, { color }]) => `--color-${key}: ${color};`);

  return (
    <div
      data-slot="chart"
      data-chart={chartId}
      className={cn(
        "flex aspect-video justify-center text-xs [&_.recharts-cartesian-grid_line[stroke='#ccc']]:stroke-border/50 [&_.recharts-layer]:outline-hidden [&_.recharts-surface]:outline-hidden",
        // Recharts' internal SVG groups can receive pointer focus despite being skipped by Tab.
        "[&_.recharts-surface_g[tabindex='-1']]:outline-none",
        className
      )}
      {...props}
    >
      <style>{`[data-chart="${chartId}"] { ${colors.join(" ")} }`}</style>
      {/* Wait for the measured size before drawing the plots. */}
      <ResponsiveContainer>{children}</ResponsiveContainer>
    </div>
  );
}
