/**
 * Map marker for a wind station or buoy ("Tint" chip, wide layout).
 *
 * Wind always renders the same way: a solid dart pointing where the wind is
 * going, coloured by speed, then wind speed, on a background tinted by speed.
 * Buoys add a section tinted by wave height: double chevrons pointing where the
 * swell is going, then height and period. Chevrons and period text use the wind
 * palette, keyed off wave height. Chevrons are omitted when direction is missing.
 *
 * Chips stay centered on the station coordinate, with a Halo dot when a chip
 * cannot fit. Selecting a buoy reveals its pin and attached pointer. Full buoy
 * chips add wind whenever there is room alongside the other station readings.
 */
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  fmtHeight,
  fmtPeriod,
  fmtWind,
  heightUnit,
  screenTo,
  waveHeightInk,
  waveHeightTint,
  windInk,
  windTint,
  windUnit,
} from "./scales";
import type { ChipUnits, StationChipData } from "./types";

export const STATION_CHIP_ANCHOR = "center" as const;
const POSITION_SIZE = 24;
const HALO_RADIUS = 9;
export const STATION_CHIP_OFFSET: [number, number] = [0, 0];

export interface StationChipProps {
  station: StationChipData;
  units: ChipUnits;
  selected?: boolean;
  /** Replace the reading with a Halo dot when it overlaps another chip too heavily. */
  labelVisible?: boolean;
  /** Show only swell readings for buoys when space is limited. */
  compact?: boolean;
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
        <path d="M-3.4 5 L0 -0.5 L3.4 5" />
      </g>
    </Glyph>
  );
}

/* ------------------------------------------------------------------ */
/* Parts                                                                */
/* ------------------------------------------------------------------ */

function WindPart({
  station,
  units,
  mapBearing,
  divider,
  measureOnly,
}: StationChipProps & { divider?: boolean; measureOnly?: boolean }) {
  const w = station.wind;
  return (
    <span
      data-station-wind={measureOnly ? "measurement" : "reading"}
      aria-hidden={measureOnly || undefined}
      className={cn(
        "flex min-h-[23px] items-center gap-[5px] py-1 pr-[9px] pl-[7px] transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
        divider && "border-r border-foreground/10",
        measureOnly && "pointer-events-none opacity-0"
      )}
      style={{ background: windTint(w?.speedKmh ?? null) }}
    >
      <WindDart
        deg={w?.dirDeg != null ? screenTo(w.dirDeg, mapBearing) : null}
        color={windInk(w?.speedKmh ?? null)}
      />
      <span>
        <span className={numberClassName}>{fmtWind(w?.speedKmh ?? null, units)}</span>
        <span className={unitClassName}>{windUnit(units)}</span>
      </span>
    </span>
  );
}

function SwellPart({ station, units, mapBearing }: StationChipProps) {
  const s = station.swell;
  const color = waveHeightInk(s?.heightM ?? null);
  return (
    <span
      data-station-waves
      className="flex min-h-[23px] items-center gap-[5px] py-1 pr-[9px] pl-[7px]"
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
  station,
  labelVisible,
  selected,
  windBackground,
  waveBackground,
  splitReadings,
  showPointer,
}: {
  children: ReactNode;
  station: StationChipData;
  labelVisible: boolean;
  selected?: boolean;
  windBackground: string;
  waveBackground: string;
  splitReadings: boolean;
  showPointer: boolean;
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
  const buoy = station.kind === "buoy";
  const dotSize = buoy ? HALO_RADIUS * 2 : 16;
  const dotTint =
    buoy && station.swell !== null ? waveBackground : windTint(station.wind?.speedKmh ?? null);
  const windInset = buoy && !splitReadings ? windWidth : 0;
  const readingWidth = width - windInset;
  const hiddenInset = (readingWidth - dotSize) / 2;
  const radius = height / 2;
  const center = readingWidth / 2;
  const seam = splitReadings && width ? windWidth / width : 0;
  const bottomEdge = showPointer
    ? `H${center + 6} L${center} ${height + 6} L${center - 6} ${height} H${radius}`
    : `H${radius}`;

  return (
    <div
      data-station-pointer={showPointer || undefined}
      className={cn("relative", showPointer && "pb-[6px]")}
    >
      {!showPointer && (
        <div
          data-station-surface
          aria-hidden
          className={cn(
            "pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 border transition-[width,height,border-radius] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
            selected
              ? "border-foreground drop-shadow-station-chip-selected"
              : "border-foreground/6 drop-shadow-station-chip"
          )}
          style={{
            width: labelVisible ? (readingWidth ? readingWidth + 2 : "100%") : dotSize + 1,
            height: labelVisible ? height + 2 : dotSize + 1,
            borderRadius: labelVisible ? (height + 2) / 2 : buoy ? HALO_RADIUS + 0.5 : 4,
            // Match both reading sections so the backing never exposes wave tint
            // around the wind half. Dots keep their single station tint.
            background:
              labelVisible && splitReadings
                ? `linear-gradient(to right, ${windBackground} ${seam * 100}%, ${waveBackground} ${seam * 100}%)`
                : dotTint,
          }}
        />
      )}
      {showPointer && width > 0 && (
        <svg
          data-station-frame
          width={readingWidth + 2}
          height={height + (showPointer ? 8 : 2)}
          viewBox={`-1 -1 ${readingWidth + 2} ${height + (showPointer ? 8 : 2)}`}
          preserveAspectRatio="none"
          aria-hidden
          className={cn(
            "pointer-events-none absolute -top-px left-1/2 -translate-x-1/2 overflow-visible transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
            selected ? "drop-shadow-station-chip-selected" : "drop-shadow-station-chip"
          )}
          style={{ width: readingWidth + 2 }}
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
            d={`M${radius} 0 H${readingWidth - radius} A${radius} ${radius} 0 0 1 ${readingWidth - radius} ${height}
              ${bottomEdge}
              A${radius} ${radius} 0 0 1 ${radius} 0 Z`}
            fill={`url(#${gradientId})`}
            strokeWidth={selected ? 2 : 1}
            strokeLinejoin="round"
            className={selected ? "stroke-foreground" : "stroke-foreground/6"}
          />
        </svg>
      )}
      {/* Both halves stay at their natural widths for collision checks. Reveal
          wind by moving and unclipping the paint, without resizing the layout. */}
      <div
        ref={bodyRef}
        data-station-readings
        className={cn(
          "relative flex items-stretch overflow-hidden rounded-full transition-[clip-path,opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          labelVisible ? "pointer-events-auto" : "pointer-events-none"
        )}
        style={{
          opacity: labelVisible ? 1 : 0,
          transform: `translateX(${-windInset / 2}px)`,
          clipPath: labelVisible
            ? `inset(0px 0px 0px ${windInset}px round ${radius}px)`
            : `inset(0px ${hiddenInset}px 0px ${windInset + hiddenInset}px round ${buoy ? HALO_RADIUS : 4}px)`,
        }}
      >
        {children}
      </div>
      {!showPointer && <StationPosition station={station} centerOnly visible={!labelVisible} />}
    </div>
  );
}

function StationPosition({
  station,
  selected,
  centerOnly = false,
  visible = true,
}: {
  station: StationChipData;
  selected?: boolean;
  centerOnly?: boolean;
  visible?: boolean;
}) {
  const buoy = station.kind === "buoy";
  const waveReading = buoy && station.swell !== null;
  const color = waveReading
    ? waveHeightInk(station.swell?.heightM ?? null)
    : windInk(station.wind?.speedKmh ?? null);
  const tint = waveReading
    ? waveHeightTint(station.swell?.heightM ?? null)
    : windTint(station.wind?.speedKmh ?? null);

  return (
    <svg
      data-station-position={visible || undefined}
      data-station-dot={centerOnly || undefined}
      width={POSITION_SIZE}
      height={POSITION_SIZE}
      viewBox="-12 -12 24 24"
      aria-hidden
      className={cn(
        "absolute block overflow-visible",
        centerOnly
          ? "pointer-events-none top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 transition-[opacity,scale] duration-200 ease-out motion-reduce:transition-none"
          : "bottom-0 left-0"
      )}
      style={centerOnly ? { opacity: visible ? 1 : 0, scale: visible ? 1 : 0.5 } : undefined}
    >
      {selected && (
        <circle r={HALO_RADIUS + 2} strokeWidth={1.5} className="fill-card/90 stroke-ring" />
      )}
      <g className="drop-shadow-station-position" fill={tint}>
        {!centerOnly &&
          (buoy ? (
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
          ))}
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
  const { station, selected, labelVisible = true, compact = false } = props;
  const showSwell = station.kind === "buoy";
  const showWind = station.kind === "wind" || (!compact && station.wind !== null);
  // Keep the natural wind width measurable while it is absent from a compact buoy.
  const measureWind = compact && station.kind === "buoy" && station.wind !== null && showSwell;
  const splitReadings = showWind && showSwell;
  const showPointer = selected === true && station.kind === "buoy";
  const windBackground = windTint(station.wind?.speedKmh ?? null);
  const waveBackground = waveHeightTint(station.swell?.heightM ?? null);

  return (
    <div
      data-station-chip
      data-station-layout={compact ? "compact" : "full"}
      data-station-presentation={labelVisible ? "chip" : "dot"}
      title={station.name}
      style={{ scale: selected ? 1 : "var(--station-label-scale, 1)" }}
      className="relative size-[24px] origin-center cursor-pointer font-sans leading-none whitespace-nowrap text-foreground tabular-nums select-none"
    >
      <div
        data-station-label
        aria-hidden={!labelVisible}
        className={cn(
          "pointer-events-none absolute left-1/2 w-max -translate-x-1/2",
          showPointer ? "bottom-[26px] origin-bottom" : "top-1/2 -translate-y-1/2"
        )}
      >
        <div className={cn("relative", station.stale && labelVisible && "opacity-50 grayscale")}>
          {selected && (
            <div
              data-station-name
              className="pointer-events-auto absolute bottom-[calc(100%+3px)] left-1/2 -translate-x-1/2 rounded-sm bg-foreground px-[5px] py-0.5 text-[10px] font-semibold text-card"
            >
              {station.name}
            </div>
          )}
          <ChipFrame
            station={station}
            labelVisible={labelVisible}
            selected={selected}
            windBackground={showWind ? windBackground : waveBackground}
            waveBackground={showSwell ? waveBackground : windBackground}
            splitReadings={splitReadings}
            showPointer={showPointer}
          >
            {(showWind || measureWind) && (
              <WindPart {...props} divider={showSwell} measureOnly={measureWind} />
            )}
            {showSwell && <SwellPart {...props} />}
          </ChipFrame>
        </div>
      </div>
      {showPointer && <StationPosition station={station} selected={selected} />}
    </div>
  );
}
