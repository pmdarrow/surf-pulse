import type { ReactElement } from "react";
import { Settings } from "lucide-react";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import {
  WIND_SPEED_LABELS,
  WAVE_HEIGHT_LABELS,
  TEMPERATURE_LABELS,
  type UserPreferences,
  type WindSpeedUnit,
  type WaveHeightUnit,
  type TemperatureUnit,
} from "@/lib/preferences";

type Props = {
  preferences: UserPreferences;
  onChange: (preferences: UserPreferences) => void;
  /** Show only the cog, for headers that have no room for the unit summary. */
  compact?: boolean;
  /** A trigger of the caller's own, given the unit summary to name itself with. */
  trigger?: (unitSummary: string) => ReactElement;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
};

export function PreferencesDropdown({
  preferences,
  onChange,
  compact,
  trigger,
  side,
  align = "end",
}: Props) {
  const handleWindSpeedChange = (value: string) => {
    onChange({ ...preferences, windSpeed: value as WindSpeedUnit });
  };

  const handleWaveHeightChange = (value: string) => {
    onChange({ ...preferences, waveHeight: value as WaveHeightUnit });
  };

  const handleTemperatureChange = (value: string) => {
    onChange({ ...preferences, temperature: value as TemperatureUnit });
  };

  const unitSummary = [
    WIND_SPEED_LABELS[preferences.windSpeed],
    WAVE_HEIGHT_LABELS[preferences.waveHeight],
    TEMPERATURE_LABELS[preferences.temperature],
  ].join(" · ");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {trigger ? (
          trigger(unitSummary)
        ) : compact ? (
          <Button size="icon-sm" aria-label={`Units: ${unitSummary}`}>
            <Settings className="size-4" />
          </Button>
        ) : (
          <Button size="sm" className="text-xs">
            <Settings className="size-4" />
            {unitSummary}
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={side}
        align={align}
        sideOffset={side === "right" ? 12 : undefined}
        className="w-48"
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        <DropdownMenuLabel>Wind Speed</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={preferences.windSpeed} onValueChange={handleWindSpeedChange}>
          <DropdownMenuRadioItem value="knots">Knots</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="mph">Miles per hour</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="kmh">Kilometers per hour</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>

        <DropdownMenuSeparator />

        <DropdownMenuLabel>Wave Height</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={preferences.waveHeight}
          onValueChange={handleWaveHeightChange}
        >
          <DropdownMenuRadioItem value="feet">Feet</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="meters">Meters</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>

        <DropdownMenuSeparator />

        <DropdownMenuLabel>Temperature</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={preferences.temperature}
          onValueChange={handleTemperatureChange}
        >
          <DropdownMenuRadioItem value="celsius">Celsius</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="fahrenheit">Fahrenheit</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
