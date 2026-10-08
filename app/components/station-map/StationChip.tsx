/**
 * Map marker for a wind station or buoy ("Frost" chip, wide layout).
 *
 * Wind always renders the same way: a solid dart pointing where the wind is
 * going, coloured by speed, then speed–gust. Buoys add a swell section to the
 * right: double chevrons pointing where the swell is going, coloured by period,
 * then height and period. The chevrons are omitted when direction is missing.
 *
 * A short line connects the chip to the position symbol. Use the bottom anchor and
 * offset so its center stays on the station coordinate, including when selected.
 */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  fmtHeight,
  fmtPeriod,
  fmtWind,
  heightUnit,
  periodColor,
  screenTo,
  windColor,
  windUnit,
} from "./scales";
import type { ChipUnits, StationChipData } from "./types";

export const STATION_CHIP_ANCHOR = "bottom" as const;
const POSITION_SIZE = 18;
export const STATION_CHIP_OFFSET: [number, number] = [0, POSITION_SIZE / 2];

export interface StationChipProps {
  station: StationChipData;
  units: ChipUnits;
  selected?: boolean;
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
    <span className="flex items-center gap-[5px]">
      <WindDart
        deg={w?.dirDeg != null ? screenTo(w.dirDeg, mapBearing) : null}
        color={windColor(w?.speedKmh ?? null)}
      />
      <span>
        <span className={numberClassName}>{fmtWind(w?.speedKmh ?? null, units)}</span>
        {w?.gustKmh != null && (
          <span className={cn(numberClassName, "font-medium text-muted-foreground")}>
            –{fmtWind(w.gustKmh, units)}
          </span>
        )}
        <span className={unitClassName}>{windUnit(units)}</span>
      </span>
    </span>
  );
}

function SwellPart({ station, units, mapBearing }: StationChipProps) {
  const s = station.swell;
  const color = periodColor(s?.periodS ?? null);
  return (
    <span className="flex items-center gap-[5px]">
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

function StationPosition({
  kind,
  selected,
}: {
  kind: StationChipData["kind"];
  selected?: boolean;
}) {
  return (
    <svg
      width={POSITION_SIZE}
      height={POSITION_SIZE + 8}
      viewBox="0 -8 18 26"
      aria-hidden
      className="block flex-none overflow-visible"
    >
      <line x1={9} y1={-8} x2={9} y2={3.5} strokeWidth={1.25} className="stroke-foreground/25" />
      <g className="drop-shadow-station-position">
        {selected && <circle cx={9} cy={9} r={8} className="fill-card/90 stroke-ring" />}
        {kind === "buoy" ? (
          <path
            d="M9 2.5 15.5 9 9 15.5 2.5 9Z"
            strokeWidth={2}
            strokeLinejoin="round"
            className="fill-station-buoy stroke-card"
          />
        ) : (
          <circle cx={9} cy={9} r={5.5} strokeWidth={2} className="fill-station-land stroke-card" />
        )}
      </g>
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Chip                                                                 */
/* ------------------------------------------------------------------ */

export function StationChip(props: StationChipProps) {
  const { station, selected } = props;
  const showSwell = station.kind === "buoy" && station.swell !== null;
  const showWind = station.wind !== null || !showSwell;
  const splitReadings = showWind && showSwell;

  return (
    <div
      title={station.name}
      className="flex w-max cursor-pointer flex-col items-center font-sans leading-none whitespace-nowrap text-foreground tabular-nums select-none"
    >
      <div className={cn("flex flex-col items-center", station.stale && "opacity-50 grayscale")}>
        {selected && (
          <div className="mb-[3px] rounded-sm bg-foreground px-[5px] py-0.5 text-[10px] font-semibold text-card">
            {station.name}
          </div>
        )}
        <div
          className={cn(
            "items-center gap-[7px] rounded-full border border-card/90 bg-card/72 py-1 backdrop-blur-[8px] backdrop-saturate-[1.6]",
            splitReadings
              ? "grid grid-cols-[1fr_1px_1fr] justify-items-center px-[9px]"
              : "flex pr-[11px] pl-[7px]",
            selected ? "shadow-station-chip-selected" : "shadow-station-chip"
          )}
        >
          {showWind && <WindPart {...props} />}
          {splitReadings && <span className="w-px self-stretch bg-foreground/10" />}
          {showSwell && <SwellPart {...props} />}
        </div>
      </div>
      <StationPosition kind={station.kind} selected={selected} />
    </div>
  );
}
