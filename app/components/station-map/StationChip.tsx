/**
 * Map marker for a wind station or buoy ("Tint" chip, wide layout).
 *
 * Wind always renders the same way: a solid dart pointing where the wind is
 * going, coloured by speed, then wind speed, on a background tinted by speed.
 * Buoys add a section tinted by wave height: double chevrons pointing where the
 * swell is going, then height and period. The chevrons and period text use the
 * same base colour as the tint. Chevrons are omitted when direction is missing.
 *
 * The chip and its tinted pointer share one outline and shadow. Use the bottom
 * anchor and offset so the Halo pin stays on the station coordinate. Buoys
 * are round; wind stations are rounded squares, each tinted like its reading.
 */
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  fmtHeight,
  fmtPeriod,
  fmtWind,
  heightUnit,
  screenTo,
  waveHeightColor,
  waveHeightTint,
  windColor,
  windTint,
  windUnit,
} from "./scales";
import type { ChipUnits, StationChipData } from "./types";

export const STATION_CHIP_ANCHOR = "bottom" as const;
const POSITION_SIZE = 24;
const HALO_RADIUS = 9;
export const STATION_CHIP_OFFSET: [number, number] = [0, POSITION_SIZE / 2];

export interface StationChipProps {
  station: StationChipData;
  units: ChipUnits;
  selected?: boolean;
  /** Keep the position symbol visible when the map fades a crowded label. */
  labelVisible?: boolean;
  /** Current map bearing (`map.getBearing()`), so arrows stay true when rotated. */
  mapBearing?: number;
}

const numberClassName = "text-[13px] font-bold tracking-[-0.2px]";
const unitClassName = "ml-px text-[9px] font-semibold text-muted-foreground";

/* ------------------------------------------------------------------ */
/* Glyphs — drawn pointing up, rotated to the travel bearing            */
/* ------------------------------------------------------------------ */

function Glyph({ deg, children }: { deg: number | null; children: ReactNode }) {
  if (deg === null) {
    return <span className="w-[15px] text-center text-[10px] font-bold">–</span>;
  }
  return (
    <svg
      width={15}
      height={15}
      viewBox="-8 -8 16 16"
      aria-hidden
      className="block flex-none overflow-visible"
    >
      <g transform={`rotate(${deg})`}>{children}</g>
    </svg>
  );
}

function WindDart({ deg, color }: { deg: number | null; color: string }) {
  return (
    <Glyph deg={deg}>
      <path d="M0 -7 L5 5 L0 2.4 L-5 5 Z" fill={color} />
    </Glyph>
  );
}

function SwellChevrons({ deg, color }: { deg: number; color: string }) {
  return (
    <Glyph deg={deg}>
      <g fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
        <path d="M-3.4 -1 L0 -6.5 L3.4 -1" />
        <path d="M-3.4 5 L0 -0.5 L3.4 5" opacity={0.55} />
      </g>
    </Glyph>
  );
}

/* ------------------------------------------------------------------ */
/* Parts                                                                */
/* ------------------------------------------------------------------ */

function WindPart({ station, units, mapBearing }: StationChipProps) {
  const w = station.wind;
  return (
    <span
      data-station-wind
      className="flex items-center gap-[5px] py-1 pr-[9px] pl-[7px]"
      style={{ background: windTint(w?.speedKmh ?? null) }}
    >
      <WindDart
        deg={w?.dirDeg != null ? screenTo(w.dirDeg, mapBearing) : null}
        color={windColor(w?.speedKmh ?? null)}
      />
      <span>
        <span className={numberClassName}>{fmtWind(w?.speedKmh ?? null, units)}</span>
        <span className={unitClassName}>{windUnit(units)}</span>
      </span>
    </span>
  );
}

function SwellPart({
  station,
  units,
  mapBearing,
  divider,
}: StationChipProps & { divider?: boolean }) {
  const s = station.swell;
  const color = waveHeightColor(s?.heightM ?? null);
  return (
    <span
      data-station-waves
      className={cn(
        "flex items-center gap-[5px] py-1 pr-[9px] pl-[7px]",
        divider && "border-l border-foreground/10"
      )}
      style={{ background: waveHeightTint(s?.heightM ?? null) }}
    >
      {s?.dirDeg != null && <SwellChevrons deg={screenTo(s.dirDeg, mapBearing)} color={color} />}
      <span>
        <span className={numberClassName}>{fmtHeight(s?.heightM ?? null, units)}</span>
        <span className={unitClassName}>{heightUnit(units)}</span>
        <span className={cn(numberClassName, "ml-1")} style={{ color }}>
          {fmtPeriod(s?.periodS ?? null)}
        </span>
      </span>
    </span>
  );
}

function ChipFrame({
  children,
  selected,
  windBackground,
  waveBackground,
  splitReadings,
}: {
  children: ReactNode;
  selected?: boolean;
  windBackground: string;
  waveBackground: string;
  splitReadings: boolean;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const gradientId = useId();
  const [size, setSize] = useState({ width: 0, height: 0, windWidth: 0 });

  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const wind = body.querySelector<HTMLElement>("[data-station-wind]");
    // Measure the natural widths so the pointer continues the correct tint,
    // including when the two reading sections have different widths.
    const measure = () => {
      const next = {
        width: body.offsetWidth,
        height: body.offsetHeight,
        windWidth: wind?.offsetWidth ?? 0,
      };
      setSize((previous) =>
        previous.width === next.width &&
        previous.height === next.height &&
        previous.windWidth === next.windWidth
          ? previous
          : next
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    if (wind) observer.observe(wind);
    return () => observer.disconnect();
  }, [splitReadings]);

  const { width, height, windWidth } = size;
  const radius = height / 2;
  const center = width / 2;
  const seam = width ? windWidth / width : 0;

  return (
    <div className="relative pb-[6px]">
      {width > 0 && (
        <svg
          data-station-frame
          width={width + 2}
          height={height + 8}
          viewBox={`-1 -1 ${width + 2} ${height + 8}`}
          aria-hidden
          className={cn(
            "pointer-events-none absolute -top-px -left-px overflow-visible",
            selected ? "drop-shadow-station-chip-selected" : "drop-shadow-station-chip"
          )}
        >
          <defs>
            <linearGradient id={gradientId}>
              <stop offset={0} stopColor={windBackground} />
              <stop offset={seam} stopColor={windBackground} />
              <stop offset={seam} stopColor={waveBackground} />
              <stop offset={1} stopColor={waveBackground} />
            </linearGradient>
          </defs>
          <path
            d={`M${radius} 0 H${width - radius} A${radius} ${radius} 0 0 1 ${width - radius} ${height}
              H${center + 6} L${center} ${height + 6} L${center - 6} ${height} H${radius}
              A${radius} ${radius} 0 0 1 ${radius} 0 Z`}
            fill={`url(#${gradientId})`}
            strokeWidth={selected ? 2 : 1}
            strokeLinejoin="round"
            className={selected ? "stroke-foreground" : "stroke-foreground/6"}
          />
        </svg>
      )}
      <div ref={bodyRef} className="relative flex items-stretch overflow-hidden rounded-full">
        {children}
      </div>
    </div>
  );
}

function StationPosition({ station, selected }: { station: StationChipData; selected?: boolean }) {
  const buoy = station.kind === "buoy";
  const waveReading = buoy && station.swell !== null;
  const color = waveReading
    ? waveHeightColor(station.swell?.heightM ?? null)
    : windColor(station.wind?.speedKmh ?? null);
  const tint = waveReading
    ? waveHeightTint(station.swell?.heightM ?? null)
    : windTint(station.wind?.speedKmh ?? null);

  return (
    <svg
      data-station-position
      width={POSITION_SIZE}
      height={POSITION_SIZE}
      viewBox="-12 -12 24 24"
      aria-hidden
      className="absolute bottom-0 left-0 block overflow-visible"
    >
      {selected && (
        <circle r={HALO_RADIUS + 2} strokeWidth={1.5} className="fill-card/90 stroke-ring" />
      )}
      <g className="drop-shadow-station-position" fill={tint}>
        {buoy ? (
          <circle r={HALO_RADIUS} strokeOpacity={0.08} className="stroke-foreground" />
        ) : (
          <rect
            x={-8}
            y={-8}
            width={16}
            height={16}
            rx={4}
            strokeOpacity={0.08}
            className="stroke-foreground"
          />
        )}
        {buoy ? (
          <circle r={3.2} fill={color} />
        ) : (
          <rect x={-2.88} y={-2.88} width={5.76} height={5.76} rx={1.4} fill={color} />
        )}
      </g>
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Chip                                                                 */
/* ------------------------------------------------------------------ */

export function StationChip(props: StationChipProps) {
  const { station, selected, labelVisible = true } = props;
  const showSwell = station.kind === "buoy" && station.swell !== null;
  const showWind = station.wind !== null || !showSwell;
  const splitReadings = showWind && showSwell;
  const windBackground = windTint(station.wind?.speedKmh ?? null);
  const waveBackground = waveHeightTint(station.swell?.heightM ?? null);

  return (
    <div
      title={station.name}
      style={{ scale: selected ? 1 : "var(--station-label-scale, 1)" }}
      className="relative size-[24px] origin-center cursor-pointer font-sans leading-none whitespace-nowrap text-foreground tabular-nums select-none"
    >
      <div
        data-station-label
        aria-hidden={!labelVisible}
        style={{
          opacity: labelVisible ? (selected ? 1 : "var(--station-label-opacity, 1)") : 0,
        }}
        className={cn(
          "absolute bottom-[26px] left-1/2 w-max origin-bottom -translate-x-1/2 transition-opacity duration-150 ease-out motion-reduce:transition-none",
          !labelVisible && "pointer-events-none"
        )}
      >
        <div className={cn("flex flex-col items-center", station.stale && "opacity-50 grayscale")}>
          {selected && (
            <div className="mb-[3px] rounded-sm bg-foreground px-[5px] py-0.5 text-[10px] font-semibold text-card">
              {station.name}
            </div>
          )}
          <ChipFrame
            selected={selected}
            windBackground={showWind ? windBackground : waveBackground}
            waveBackground={showSwell ? waveBackground : windBackground}
            splitReadings={splitReadings}
          >
            {showWind && <WindPart {...props} />}
            {showSwell && <SwellPart {...props} divider={splitReadings} />}
          </ChipFrame>
        </div>
      </div>
      <StationPosition station={station} selected={selected} />
    </div>
  );
}
