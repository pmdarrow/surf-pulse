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
  type UserPreferences,
  type WindSpeedUnit,
  type WaveHeightUnit,
  type TemperatureUnit,
  setPreferences,
} from "@/lib/preferences";

type Props = {
  preferences: UserPreferences;
};

export function PreferencesDropdown({ preferences }: Props) {
  const handleWindSpeedChange = (value: string) => {
    setPreferences({ ...preferences, windSpeed: value as WindSpeedUnit });
    window.location.reload();
  };

  const handleWaveHeightChange = (value: string) => {
    setPreferences({ ...preferences, waveHeight: value as WaveHeightUnit });
    window.location.reload();
  };

  const handleTemperatureChange = (value: string) => {
    setPreferences({ ...preferences, temperature: value as TemperatureUnit });
    window.location.reload();
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-foreground">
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
