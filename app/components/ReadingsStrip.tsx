import type { ReactNode } from "react";
import { convertTemperature, formatDir } from "@/lib/formatting";
import type { UserPreferences } from "@/lib/preferences";
import type { MapStation } from "@/lib/station-map";
import { cn } from "@/lib/utils";
import {
  BLUE_PILL_FILL,
  fmtHeight,
  fmtWind,
  heightUnit,
  PERIOD_PILL_FILL,
  screenTo,
  WIND_PILL_FILL,
  windUnit,
} from "@/components/station-map/scales";
import { SwellChevrons } from "@/components/station-map/SwellChevrons";

const label = "text-2xs leading-4 font-medium whitespace-nowrap text-muted-foreground";
const figure = "text-lg leading-6 font-bold tracking-[-0.01em] whitespace-nowrap";
// leading-none keeps the small unit from stretching its figure's line box past the figure's own
// line height, which would leave the tile a fractional height.
const unit = "ml-0.5 text-2xs leading-none font-semibold";
const tile = "flex shrink-0 overflow-hidden rounded-lg border border-tile-edge";
const cell = "flex flex-col justify-center px-2 py-1.5";

function Reading({ children, suffix }: { children: ReactNode; suffix?: string }) {
  return (
    <span className={figure}>
      {children}
      {suffix && <span className={unit}>{suffix}</span>}
    </span>
  );
}

/**
 * A station's readings on one line: wind with its gust above the unit, waves beside
 * their period, then air and sea temperature. A station without a sensor
 * simply has no tile, or no cell, for it.
 */
export function ReadingsStrip({
  station,
  units,
  className,
}: {
  station: Pick<MapStation, "wind" | "swell" | "airTempC" | "seaTempC">;
  units: UserPreferences;
  className?: string;
}) {
  const { wind, swell } = station;
  const speed = wind?.speedKmh ?? null;
  const gust = wind?.gustKmh ?? null;
  // The gust rides above the unit, beside the wind speed.
  const showGust = speed !== null && gust !== null;
  const air = convertTemperature(station.airTempC ?? null, units.temperature);
  const sea = convertTemperature(station.seaTempC ?? null, units.temperature);

  if (!wind && !swell && air === null && sea === null) {
    return <p className={cn("text-sm text-muted-foreground", className)}>No readings.</p>;
  }

  return (
    <div
      className={cn(
        "scrollbar-none flex gap-1.5 overflow-x-auto [&::-webkit-scrollbar]:hidden",
        className
      )}
    >
      {wind && (
        <div className={tile} style={{ background: WIND_PILL_FILL }}>
          <div className={cell}>
            <span className={label}>
              Wind{wind.dirDeg !== null && ` ${formatDir(wind.dirDeg)}`}
            </span>
            <span className="flex items-center gap-1">
              {wind.dirDeg !== null && (
                <svg width={13} height={13} viewBox="-8 -8 16 16" aria-hidden className="shrink-0">
                  <path
                    d="M0 -7 L5 5 L0 2.4 L-5 5 Z"
                    fill="currentColor"
                    transform={`rotate(${screenTo(wind.dirDeg)})`}
                  />
                </svg>
              )}
              {showGust ? (
                // The unit stays on the speed's baseline; the gust sits directly above it.
                <span className={figure}>
                  {fmtWind(speed, units)}
                  <span className={cn(unit, "relative inline-block")}>
                    {windUnit(units)}
                    <span
                      aria-label={`gusting ${fmtWind(gust, units)}`}
                      className="absolute bottom-full left-0 text-[0.625rem] leading-none"
                    >
                      {fmtWind(gust, units)}
                    </span>
                  </span>
                </span>
              ) : (
                <Reading suffix={windUnit(units)}>{fmtWind(speed ?? gust, units)}</Reading>
              )}
            </span>
          </div>
        </div>
      )}
      {swell && (
        <div className={tile}>
          <div className={cell} style={{ background: BLUE_PILL_FILL }}>
            <span className={label}>
              Waves{swell.dirDeg !== null && ` ${formatDir(swell.dirDeg)}`}
            </span>
            <span className="flex items-center gap-1">
              {swell.dirDeg !== null && (
                <SwellChevrons
                  deg={screenTo(swell.dirDeg)}
                  width={13}
                  height={13}
                  aria-hidden
                  className="shrink-0"
                />
              )}
              <Reading suffix={heightUnit(units)}>{fmtHeight(swell.heightM, units)}</Reading>
            </span>
          </div>
          <div className={cell} style={{ background: PERIOD_PILL_FILL }}>
            <span className={label}>Period</span>
            <Reading suffix="s">{swell.periodS === null ? "–" : swell.periodS.toFixed(1)}</Reading>
          </div>
        </div>
      )}
      {(air !== null || sea !== null) && (
        <div className={cn(tile, "divide-x divide-temp-edge border-temp-edge bg-temp")}>
          {(
            [
              ["Air", air],
              ["Sea", sea],
            ] as const
          )
            // A land station has no sea temperature, so it gets no Sea cell.
            .flatMap(([name, value]) => (value === null ? [] : [[name, value] as const]))
            .map(([name, value]) => (
              <div
                key={name}
                className={cell}
                style={{ background: name === "Air" ? "var(--air-fill)" : "var(--sea-fill)" }}
              >
                <span className={label}>{name}</span>
                <span className="text-base leading-6 font-bold whitespace-nowrap">
                  {`${value.toFixed(1)}°`}
                </span>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
