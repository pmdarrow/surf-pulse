import type { Station } from "@db/schema";
import { toTitleCase, formatSource } from "@/lib/formatting";
import { Badge } from "./ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger } from "./ui/select";

function formatStationName(station: Station): string {
  const rawName = station.stationName ?? station.stationId;
  const withoutBuoy = rawName
    .replace(/\bbuoy\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return withoutBuoy === withoutBuoy.toUpperCase() ? toTitleCase(withoutBuoy) : withoutBuoy;
}

function StationLabel({ station, large }: { station: Station; large?: boolean }) {
  return (
    <div className="flex flex-col items-start gap-0.5">
      <div className="flex items-center gap-2">
        <span className={large ? "font-semibold text-lg" : "font-semibold"}>
          {formatStationName(station)}
        </span>
        <Badge variant="outline" className="text-xs">
          {station.stationType === "buoy" ? "Buoy" : "Land"}
        </Badge>
      </div>
      <span className="text-sm text-muted-foreground">
        {station.stationId} · {formatSource(station.source)}
      </span>
    </div>
  );
}

type Props = {
  stations: Station[];
  selectedIndex: number;
  onSelectIndex: (index: number) => void;
};

export function StationNav({ stations, selectedIndex, onSelectIndex }: Props) {
  return (
    <div className="px-4 sm:px-0 pb-4">
      <Select
        value={String(selectedIndex)}
        onValueChange={(value: string) => onSelectIndex(Number(value))}
      >
        <SelectTrigger className="w-auto h-auto! py-2 bg-card">
          {/* Grid stacks all items in the same cell - container sizes to widest */}
          <span className="grid *:col-start-1 *:row-start-1">
            {stations.map((station, index) => (
              <span
                key={`${station.source}:${station.stationId}`}
                className={index === selectedIndex ? "visible" : "invisible"}
              >
                <StationLabel station={station} large />
              </span>
            ))}
          </span>
        </SelectTrigger>
        <SelectContent position="popper" align="start">
          {stations.map((station, index) => (
            <SelectItem
              key={`${station.source}:${station.stationId}`}
              value={String(index)}
              className="py-2"
            >
              <StationLabel station={station} />
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
