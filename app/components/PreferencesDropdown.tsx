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
import type {
  UserPreferences,
  WindSpeedUnit,
  WaveHeightUnit,
  TemperatureUnit,
  Theme,
} from "@/lib/preferences";

type Props = {
  preferences: UserPreferences;
  onChange: (preferences: UserPreferences) => void;
};

export function PreferencesDropdown({ preferences, onChange }: Props) {
  const handleWindSpeedChange = (value: string) => {
    onChange({ ...preferences, windSpeed: value as WindSpeedUnit });
  };

  const handleWaveHeightChange = (value: string) => {
    onChange({ ...preferences, waveHeight: value as WaveHeightUnit });
  };

  const handleTemperatureChange = (value: string) => {
    onChange({ ...preferences, temperature: value as TemperatureUnit });
  };

  const handleThemeChange = (value: string) => {
    onChange({ ...preferences, theme: value as Theme });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-foreground focus-visible:ring-cyan-400/50"
        >
          <Settings className="size-5" />
          <span className="sr-only">Preferences</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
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

        <DropdownMenuSeparator />

        <DropdownMenuLabel>Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={preferences.theme} onValueChange={handleThemeChange}>
          <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
