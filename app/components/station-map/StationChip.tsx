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
 * cannot fit. Selecting a station lifts and enlarges its full reading beneath a
 * name tag. Unselected buoy chips add wind whenever there is room alongside
 * the other station readings.
 */
import { memo, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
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

export interface StationChipMeasurements {
  width: number;
  height: number;
  windWidth: number;
  waveWidth: number;
}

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
  /** Natural reading dimensions, reported only when they change. */
  onMeasure?: (size: StationChipMeasurements) => void;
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
        "flex min-h-[23px] items-center gap-[5px] py-1 pr-[9px] pl-[7px] transition-opacity duration-[var(--station-focus-duration,300ms)] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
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
  onMeasure,
}: {
  children: ReactNode;
  station: StationChipData;
  labelVisible: boolean;
  selected?: boolean;
  windBackground: string;
  waveBackground: string;
  splitReadings: boolean;
  onMeasure?: StationChipProps["onMeasure"];
}) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const surfaceSizeRef = useRef<{ width: number; height: number } | null>(null);
  const surfaceAnimationRef = useRef<Animation | null>(null);
  const [size, setSize] = useState<StationChipMeasurements>({
    width: 0,
    height: 0,
    windWidth: 0,
    waveWidth: 0,
  });

  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const wind = body.querySelector<HTMLElement>("[data-station-wind]");
    const waves = body.querySelector<HTMLElement>("[data-station-waves]");
    let previous: StationChipMeasurements | undefined;
    // Measure the natural widths so the backing matches both reading sections.
    const measure = () => {
      const next = {
        width: body.offsetWidth,
        height: body.offsetHeight,
        windWidth: wind?.offsetWidth ?? 0,
        waveWidth: waves?.offsetWidth ?? 0,
      };
      if (
        previous?.width === next.width &&
        previous.height === next.height &&
        previous.windWidth === next.windWidth &&
        previous.waveWidth === next.waveWidth
      )
        return;
      previous = next;
      setSize(next);
      onMeasure?.(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    if (wind) observer.observe(wind);
    if (waves) observer.observe(waves);
    return () => observer.disconnect();
  }, [onMeasure]);

  const { width, height, windWidth } = size;
  const buoy = station.kind === "buoy";
  const dotSize = buoy ? HALO_RADIUS * 2 : 16;
  const dotTint =
    buoy && station.swell !== null ? waveBackground : windTint(station.wind?.speedKmh ?? null);
  const windInset = buoy && !splitReadings ? windWidth : 0;
  const readingWidth = width - windInset;
  const hiddenInset = (readingWidth - dotSize) / 2;
  const radius = height / 2;
  const seam = splitReadings && width ? windWidth / width : 0;
  const surfaceWidth = labelVisible ? readingWidth + 2 : dotSize + 1;
  const surfaceHeight = labelVisible ? height + 2 : dotSize + 1;

  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || !width || !height) return;
    const previous = surfaceSizeRef.current;
    surfaceSizeRef.current = { width: surfaceWidth, height: surfaceHeight };
    if (previous?.width === surfaceWidth && previous.height === surfaceHeight) return;

    // Paint the new size once, then morph its rasterized surface with a transform.
    // Animating width/height repaints the blurred shadow on every map frame.
    if (!previous) return;
    const animation = surfaceAnimationRef.current;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      animation?.cancel();
      return;
    }
    // When zoom reverses mid-morph, continue from the currently displayed size.
    const matrix =
      animation?.playState === "running"
        ? new DOMMatrixReadOnly(getComputedStyle(surface).transform)
        : null;
    animation?.cancel();
    surfaceAnimationRef.current = surface.animate(
      [
        {
          transform: `scale(${(previous.width * (matrix?.a ?? 1)) / surfaceWidth}, ${(previous.height * (matrix?.d ?? 1)) / surfaceHeight})`,
        },
        { transform: "scale(1, 1)" },
      ],
      { duration: selected ? 100 : 300, easing: "cubic-bezier(0.22,1,0.36,1)" }
    );
  }, [width, height, surfaceWidth, surfaceHeight, selected]);

  useLayoutEffect(() => () => surfaceAnimationRef.current?.cancel(), []);

  return (
    <div className="relative">
      <div
        ref={surfaceRef}
        data-station-surface
        aria-hidden
        className={cn(
          "pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 border border-foreground/6",
          selected ? "shadow-station-chip-selected" : "shadow-station-chip"
        )}
        style={{
          width: labelVisible && !readingWidth ? "100%" : surfaceWidth,
          height: surfaceHeight,
          borderRadius: labelVisible ? (height + 2) / 2 : buoy ? HALO_RADIUS + 0.5 : 4,
          // Match both reading sections so the backing never exposes wave tint
          // around the wind half. Dots keep their single station tint.
          background:
            labelVisible && splitReadings
              ? `linear-gradient(to right, ${windBackground} ${seam * 100}%, ${waveBackground} ${seam * 100}%)`
              : dotTint,
        }}
      />
      {/* Both halves stay at their natural widths for collision checks. Reveal
          wind by moving and unclipping the paint, without resizing the layout. */}
      <div
        ref={bodyRef}
        data-station-readings
        className={cn(
          "relative flex items-stretch overflow-hidden rounded-full transition-[clip-path,opacity,transform] duration-[var(--station-focus-duration,300ms)] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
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
      <StationPosition station={station} visible={!labelVisible} />
    </div>
  );
}

function StationPosition({
  station,
  visible = true,
}: {
  station: StationChipData;
  visible?: boolean;
}) {
  const buoy = station.kind === "buoy";
  const waveReading = buoy && station.swell !== null;
  const color = waveReading
    ? waveHeightInk(station.swell?.heightM ?? null)
    : windInk(station.wind?.speedKmh ?? null);

  return (
    <svg
      data-station-position={visible || undefined}
      data-station-dot
      width={POSITION_SIZE}
      height={POSITION_SIZE}
      viewBox="-12 -12 24 24"
      aria-hidden
      className="pointer-events-none absolute top-1/2 left-1/2 block -translate-x-1/2 -translate-y-1/2 overflow-visible transition-[opacity,scale] duration-[var(--station-focus-duration,200ms)] ease-out motion-reduce:transition-none"
      style={{ opacity: visible ? 1 : 0, scale: visible ? 1 : 0.5 }}
    >
      <g className="drop-shadow-station-position" fill={color}>
        {buoy ? (
          <circle r={3.2} />
        ) : (
          <rect x={-2.88} y={-2.88} width={5.76} height={5.76} rx={1.4} />
        )}
      </g>
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Chip                                                                 */
/* ------------------------------------------------------------------ */

export const StationChip = memo(function StationChip(props: StationChipProps) {
  const {
    station,
    selected,
    labelVisible: normalLabelVisible = true,
    compact: normalCompact = false,
    onMeasure,
  } = props;
  // Selection always shows the full reading, independently of collision placement.
  const labelVisible = selected || normalLabelVisible;
  const compact = !selected && normalCompact;
  const showSwell = station.kind === "buoy";
  const showWind = station.kind === "wind" || (!compact && station.wind !== null);
  // Keep the natural wind width measurable while it is absent from a compact buoy.
  const measureWind = compact && station.kind === "buoy" && station.wind !== null && showSwell;
  const splitReadings = showWind && showSwell;
  const windBackground = windTint(station.wind?.speedKmh ?? null);
  const waveBackground = waveHeightTint(station.swell?.heightM ?? null);

  return (
    <div
      data-station-chip
      data-station-layout={compact ? "compact" : "full"}
      data-station-presentation={labelVisible ? "chip" : "dot"}
      title={station.name}
      style={{ "--station-focus-duration": selected ? "100ms" : undefined } as CSSProperties}
      className="relative size-[24px] origin-center cursor-pointer font-sans leading-none whitespace-nowrap text-foreground tabular-nums select-none"
    >
      <div
        data-station-label
        aria-hidden={!labelVisible}
        className="pointer-events-none absolute top-1/2 left-1/2 w-max origin-bottom transition-[scale,translate] duration-[var(--station-focus-duration,200ms)] ease-out motion-reduce:transition-none"
        style={{
          scale: selected ? 1.12 : 1,
          translate: selected ? "-50% calc(-50% - 6px)" : "-50% -50%",
        }}
      >
        <div className={cn("relative", station.stale && "opacity-50 grayscale")}>
          {selected && (
            <div
              data-station-name
              className="pointer-events-auto absolute bottom-[calc(100%+4px)] left-1/2 -translate-x-1/2 rounded-sm bg-foreground px-[5px] py-0.5 text-[10px] font-semibold text-card"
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
            onMeasure={onMeasure}
          >
            {(showWind || measureWind) && (
              <WindPart {...props} divider={showSwell} measureOnly={measureWind} />
            )}
            {showSwell && <SwellPart {...props} />}
          </ChipFrame>
        </div>
      </div>
    </div>
  );
});
