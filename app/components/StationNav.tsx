import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Station } from "@db/schema";
import { toTitleCase, formatSource } from "@/lib/formatting";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

function formatStationName(station: Station): string {
  const rawName = station.stationName ?? station.stationId;
  const withoutBuoy = rawName
    .replace(/\bbuoy\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return withoutBuoy === withoutBuoy.toUpperCase() ? toTitleCase(withoutBuoy) : withoutBuoy;
}

type Props = {
  stations: Station[];
  selectedIndex: number;
  onSelectIndex: (index: number) => void;
};

export function StationNav({ stations, selectedIndex, onSelectIndex }: Props) {
  const isFirst = selectedIndex === 0;
  const isLast = selectedIndex === stations.length - 1;
  const selectedStation = stations[selectedIndex];

  return (
    <div className="bg-card px-4 py-4 mb-4 rounded-none sm:rounded-xl border-y sm:border border-border">
      <div className="flex items-center justify-center gap-2">
        <Button
          variant="outline"
          size="icon"
          onClick={() => onSelectIndex(selectedIndex - 1)}
          disabled={isFirst}
          aria-label="Previous station"
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>

        <Select
          value={String(selectedIndex)}
          onValueChange={(value) => onSelectIndex(Number(value))}
        >
          <SelectTrigger className="w-auto min-w-80">
            <SelectValue asChild>
              <div className="flex items-baseline gap-2">
                <span className="font-semibold">{formatStationName(selectedStation)}</span>
                <span className="text-sm text-muted-foreground">
                  {selectedStation.stationId} · {formatSource(selectedStation.source)}
                </span>
                <Badge variant="outline" className="text-xs">
                  {selectedStation.stationType === "buoy" ? "Buoy" : "Land"}
                </Badge>
              </div>
            </SelectValue>
          </SelectTrigger>
          <SelectContent position="popper" align="start">
            {stations.map((station, index) => (
              <SelectItem
                key={`${station.source}:${station.stationId}`}
                value={String(index)}
                className="py-2"
              >
                <div className="flex items-center justify-between gap-4 w-full">
                  <div className="flex items-baseline gap-2">
                    <span className="font-semibold">{formatStationName(station)}</span>
                    <span className="text-sm text-muted-foreground">
                      {station.stationId} · {formatSource(station.source)}
                    </span>
                  </div>
                  <Badge variant="outline" className="text-xs shrink-0">
                    {station.stationType === "buoy" ? "Buoy" : "Land"}
                  </Badge>
                </div>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Button
          variant="outline"
          size="icon"
          onClick={() => onSelectIndex(selectedIndex + 1)}
          disabled={isLast}
          aria-label="Next station"
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>

      {/* Pagination dots */}
      <div className="flex justify-center gap-1.5 mt-2">
        {stations.map((_, index) => (
          <button
            key={index}
            type="button"
            onClick={() => onSelectIndex(index)}
            className={`h-2 w-2 rounded-full transition-colors ${
              index === selectedIndex
                ? "bg-cyan-500"
                : "bg-muted-foreground/30 hover:bg-muted-foreground/50"
            }`}
            aria-label={`Go to station ${index + 1}`}
          />
        ))}
      </div>
    </div>
  );
}
