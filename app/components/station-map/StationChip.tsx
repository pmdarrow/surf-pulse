/**
 * Map marker for a wind station or buoy ("Tint" chip, wide layout).
 *
 * Wind always renders the same way: a solid dart pointing where the wind is
 * going, coloured by speed, then wind speed, on a background tinted by speed.
 * Buoys add a section tinted by wave power: double chevrons pointing where the
 * swell is going, then height and period. Chevrons and period text use the wind
 * palette, keyed off wave power. Chevrons are omitted when direction is missing.
 *
 * Chips stay centered on the station coordinate, with a Halo dot when a chip
 * cannot fit. Selecting a station lifts and enlarges its reading beneath a
 * name tag.
 */
import { memo, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  fmtHeight,
  fmtPeriod,
  fmtWind,
  heightUnit,
  screenTo,
  waveAppearance,
  windInk,
  windTint,
  windUnit,
} from "./scales";
import type { ChipUnits, StationChipData, StationPalette } from "./types";

export const STATION_CHIP_ANCHOR = "center" as const;
export const STATION_CHIP_BORDER = 1;
const STATION_CHIP_SELECTED_LIFT = 6;
const STATION_CHIP_SELECTED_SCALE = 1.12;
const POSITION_SIZE = 24;
const HALO_RADIUS = 9;
const COLLAPSE_DURATION = 120;
export const STATION_CHIP_OFFSET: [number, number] = [0, 0];

export interface StationChipMeasurements {
  width: number;
  height: number;
}

export interface StationChipProps {
  station: StationChipData;
  units: ChipUnits;
  selected?: boolean;
  palette?: StationPalette;
  /** Replace the reading with a Halo dot when it overlaps another pill. */
  labelVisible?: boolean;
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
  palette,
  divider,
}: StationChipProps & { divider: boolean }) {
  const w = station.wind;
  const color = windInk(w?.speedKmh ?? null, palette);
  return (
    <span
      data-station-wind
      className={cn(
        "flex min-h-[23px] items-center gap-[5px] py-1 pr-[9px] pl-[7px]",
        divider && "border-r border-foreground/10"
      )}
      style={{
        background: windTint(w?.speedKmh ?? null, palette),
        color: palette ? color : undefined,
      }}
    >
      <WindDart deg={w?.dirDeg != null ? screenTo(w.dirDeg, mapBearing) : null} color={color} />
      <span>
        <span className={numberClassName}>{fmtWind(w?.speedKmh ?? null, units)}</span>
        <span className={unitClassName} style={{ color: palette ? "inherit" : undefined }}>
          {windUnit(units)}
        </span>
      </span>
    </span>
  );
}

function SwellPart({
  station,
  units,
  mapBearing,
  palette,
  color,
  background,
}: StationChipProps & { color: string; background: string }) {
  const s = station.swell;
  return (
    <span
      data-station-waves
      className="flex min-h-[23px] items-center gap-[5px] py-1 pr-[9px] pl-[7px]"
      style={{
        background,
        color: palette ? color : undefined,
      }}
    >
      {s?.dirDeg != null && <SwellChevrons deg={screenTo(s.dirDeg, mapBearing)} color={color} />}
      <span>
        <span className={numberClassName}>{fmtHeight(s?.heightM ?? null, units)}</span>
        <span className={unitClassName} style={{ color: palette ? "inherit" : undefined }}>
          {heightUnit(units)}
        </span>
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
  waveInk,
  palette,
  splitReadings,
  onMeasure,
}: {
  children: ReactNode;
  station: StationChipData;
  labelVisible: boolean;
  selected?: boolean;
  windBackground: string;
  waveBackground: string;
  waveInk: string;
  palette?: StationPalette;
  splitReadings: boolean;
  onMeasure?: StationChipProps["onMeasure"];
}) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const surfaceSizeRef = useRef<{ width: number; height: number } | null>(null);
  const surfaceAnimationRef = useRef<Animation | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0, windWidth: 0 });

  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const wind = splitReadings ? body.querySelector<HTMLElement>("[data-station-wind]") : null;
    let previous: typeof size | undefined;
    const measure = () => {
      const width = body.offsetWidth;
      const height = body.offsetHeight;
      const windWidth = wind?.offsetWidth ?? 0;
      const sizeChanged = previous?.width !== width || previous.height !== height;
      if (!sizeChanged && previous?.windWidth === windWidth) return;
      previous = { width, height, windWidth };
      setSize(previous);
      if (sizeChanged) onMeasure?.({ width, height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    if (wind) observer.observe(wind);
    return () => observer.disconnect();
  }, [onMeasure, splitReadings]);

  const { width, height, windWidth } = size;
  const dotSize = HALO_RADIUS * 2;
  const waveDot = station.kind === "buoy" && station.swell !== null;
  const dotTint = waveDot ? waveBackground : windBackground;
  const dotInk = waveDot ? waveInk : windInk(station.wind?.speedKmh ?? null, palette);
  const seam = splitReadings && width ? windWidth / width : 0;
  const surfaceWidth = labelVisible ? width + STATION_CHIP_BORDER * 2 : dotSize + 1;
  const surfaceHeight = labelVisible ? height + STATION_CHIP_BORDER * 2 : dotSize + 1;
  const duration = labelVisible ? (selected ? 100 : 300) : COLLAPSE_DURATION;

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
      { duration, easing: "cubic-bezier(0.22,1,0.36,1)" }
    );
  }, [width, height, surfaceWidth, surfaceHeight, duration]);

  useLayoutEffect(() => () => surfaceAnimationRef.current?.cancel(), []);

  return (
    <div className="relative" style={{ width: width || undefined }}>
      <div
        ref={surfaceRef}
        data-station-surface
        aria-hidden
        className={cn(
          "pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2",
          selected
            ? "shadow-station-chip-selected"
            : "shadow-station-chip group-hover/station-chip:[--station-outline:var(--foreground)] group-focus-visible/station-button:[--station-outline:var(--foreground)]"
        )}
        style={{
          width: labelVisible && !width ? "100%" : surfaceWidth,
          height: surfaceHeight,
          borderRadius: surfaceHeight / 2,
          // Match both reading sections so the backing never exposes wave tint
          // around the wind half. Dots keep their single station tint.
          background:
            labelVisible && splitReadings
              ? `linear-gradient(to right, ${windBackground} ${seam * 100}%, ${waveBackground} ${seam * 100}%)`
              : dotTint,
        }}
      />
      {/* Use overflow clipping to reveal the readings. An animated clip-path can
          briefly clip them back to the dot when the animation finishes. */}
      <div
        data-station-readings
        className={cn(
          "relative mx-auto flex justify-center overflow-hidden rounded-full transition-[width,opacity] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          labelVisible ? "pointer-events-auto" : "pointer-events-none"
        )}
        style={{
          width: labelVisible ? "100%" : dotSize,
          transitionDuration: `${duration}ms`,
          opacity: labelVisible ? 1 : 0,
        }}
      >
        <div ref={bodyRef} className="flex w-max flex-none items-stretch">
          {children}
        </div>
      </div>
      <StationPosition station={station} visible={!labelVisible} color={dotInk} />
    </div>
  );
}

function StationPosition({
  station,
  visible = true,
  color,
}: {
  station: StationChipData;
  visible?: boolean;
  color: string;
}) {
  const buoy = station.kind === "buoy";

  return (
    <svg
      data-station-position={visible || undefined}
      data-station-dot
      width={POSITION_SIZE}
      height={POSITION_SIZE}
      viewBox="-12 -12 24 24"
      aria-hidden
      className="pointer-events-none absolute top-1/2 left-1/2 block -translate-x-1/2 -translate-y-1/2 overflow-visible transition-[opacity,scale] duration-[var(--station-focus-duration,200ms)] ease-out motion-reduce:transition-none"
      style={{
        opacity: visible ? 1 : 0,
        scale: visible ? 1 : 0.5,
        transitionDuration: visible ? `${COLLAPSE_DURATION}ms` : undefined,
      }}
    >
      <g fill="none" stroke={color} strokeWidth={1.35} strokeLinecap="round" strokeLinejoin="round">
        {buoy ? (
          <path d="M-5 -1.7c1.25 0 1.25-1.4 2.5-1.4s1.25 1.4 2.5 1.4 1.25-1.4 2.5-1.4 1.25 1.4 2.5 1.4 M-5 2.7c1.25 0 1.25-1.4 2.5-1.4s1.25 1.4 2.5 1.4 1.25-1.4 2.5-1.4 1.25 1.4 2.5 1.4" />
        ) : (
          <path d="M-5 -0.4h8.4a1.4 1.4 0 1 0-1.3-1.9 M-5 2.7h6.8" />
        )}
      </g>
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Chip                                                                 */
/* ------------------------------------------------------------------ */

export const StationChip = memo(function StationChip(props: StationChipProps) {
  const { station, selected, labelVisible: normalLabelVisible = true, onMeasure, palette } = props;
  const labelVisible = selected || normalLabelVisible;
  const showSwell = station.swell !== null || (station.kind === "buoy" && station.wind === null);
  const showWind = station.wind !== null || !showSwell;
  const splitReadings = showWind && showSwell;
  const windBackground = windTint(station.wind?.speedKmh ?? null, palette);
  const { ink: waveInk, tint: waveBackground } = waveAppearance(station.swell, palette);

  return (
    <div
      data-station-chip
      data-station-presentation={labelVisible ? "chip" : "dot"}
      style={{ "--station-focus-duration": selected ? "100ms" : undefined } as CSSProperties}
      className="group/station-chip relative size-[24px] origin-center cursor-pointer font-sans leading-none whitespace-nowrap text-foreground tabular-nums select-none"
    >
      <div
        data-station-label
        aria-hidden={!labelVisible}
        className="pointer-events-none absolute top-1/2 left-1/2 w-max origin-bottom transition-[scale,translate] duration-[var(--station-focus-duration,200ms)] ease-out motion-reduce:transition-none"
        style={{
          scale: selected ? STATION_CHIP_SELECTED_SCALE : 1,
          translate: selected ? `-50% calc(-50% - ${STATION_CHIP_SELECTED_LIFT}px)` : "-50% -50%",
        }}
      >
        <div
          data-station-name
          aria-hidden
          className={cn(
            "absolute bottom-[calc(100%+4px)] left-1/2 -translate-x-1/2 rounded-sm bg-foreground px-[5px] py-0.5 text-[10px] font-semibold text-card",
            selected
              ? "pointer-events-auto"
              : "hidden group-hover/station-chip:block group-focus-visible/station-button:block"
          )}
        >
          {station.name}
        </div>
        <div className={cn("relative", station.stale && "opacity-50 grayscale")}>
          <ChipFrame
            station={station}
            labelVisible={labelVisible}
            selected={selected}
            windBackground={windBackground}
            waveBackground={waveBackground}
            waveInk={waveInk}
            palette={palette}
            splitReadings={splitReadings}
            onMeasure={onMeasure}
          >
            {showWind && <WindPart {...props} divider={showSwell} />}
            {showSwell && <SwellPart {...props} color={waveInk} background={waveBackground} />}
          </ChipFrame>
        </div>
      </div>
    </div>
  );
});
