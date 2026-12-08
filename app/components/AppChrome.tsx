/**
 * The parts every screen shares: the brand, the day selector, the units menu
 * and the Favourites / Map tabs, in a header and bottom tabs on a phone and a
 * side rail on wider screens.
 */
import { useId, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { History, Map as MapIcon, Settings, Star } from "lucide-react";
import { PreferencesDropdown } from "@/components/PreferencesDropdown";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAppState, useMapReturn } from "@/lib/app-state";
import { favouritesPath, mapPath, pathForDate } from "@/lib/urls";
import { cn } from "@/lib/utils";
import { formatDay, formatLongDay, shiftDate, type ViewDate } from "@/lib/view-date";

/** The wave mark of the logo. */
function BrandWave({ className }: { className?: string }) {
  // Two pages can be mounted at once, one of them hidden. A gradient defined in a
  // hidden page does not paint, so each logo needs its own.
  const gradientId = `brand-wave-${useId()}`;
  return (
    <svg
      aria-hidden="true"
      className={cn("shrink-0", className)}
      viewBox="0 0 32 32"
      fill="none"
      stroke={`url(#${gradientId})`}
      strokeLinecap="round"
    >
      <defs>
        <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--brand-from)" />
          <stop offset="100%" stopColor="var(--brand-to)" />
        </linearGradient>
      </defs>
      <path d="M4 18 Q8 12, 12 16 T20 14 T28 16" strokeWidth="3" />
      <path d="M4 22 Q8 16, 12 20 T20 18 T28 20" strokeWidth="2.5" opacity="0.7" />
    </svg>
  );
}

export function Brand({ date }: { date: string | null }) {
  return (
    <Link
      to={favouritesPath({ date })}
      aria-label="Surf Pulse, my stations"
      className="control-surface control-focus pointer-events-auto flex h-8 shrink-0 items-center gap-2 pr-3 pl-1 text-lg leading-none font-bold whitespace-nowrap text-primary max-[23.5rem]:text-base"
    >
      <BrandWave className="size-6" />
      Surf Pulse
    </Link>
  );
}

/** A calendar day as the date the calendar component works with, and back. */
function calendarDate(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date);
}

function dayOf(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const narrowWeekday = new Intl.DateTimeFormat("en-CA", { weekday: "narrow" });

function DatePicker({
  viewDate,
  hrefFor,
  onClose,
}: {
  viewDate: ViewDate;
  hrefFor: (date: string) => string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const { today } = viewDate;
  const selected = viewDate.date ?? today;
  const quick: [string, string][] = [
    ["Today", today],
    ["Yesterday", shiftDate(today, -1)],
    ["Last week", shiftDate(today, -7)],
  ];

  return (
    <>
      <div className="flex gap-2">
        {quick.map(([label, date]) => (
          <Button
            key={label}
            asChild
            variant="outline"
            size="sm"
            className={cn(
              "text-xs",
              date === selected &&
                "border-selected-edge bg-selected text-selected-foreground hover:bg-selected"
            )}
          >
            <Link
              to={hrefFor(date)}
              onClick={onClose}
              aria-current={date === selected ? "date" : undefined}
            >
              {label}
            </Link>
          </Button>
        ))}
      </div>
      <Calendar
        mode="single"
        required
        autoFocus
        showOutsideDays={false}
        selected={calendarDate(selected)}
        defaultMonth={calendarDate(selected)}
        today={calendarDate(today)}
        endMonth={calendarDate(today)}
        disabled={{ after: calendarDate(today) }}
        formatters={{ formatWeekdayName: (date) => narrowWeekday.format(date) }}
        onSelect={(date) => {
          onClose();
          const day = dayOf(date);
          if (day !== selected) void navigate(hrefFor(day));
        }}
      />
    </>
  );
}

/**
 * The day being shown. Tapping it opens a calendar to go to another day. The day
 * lives in the address, so every screen keeps it.
 */
export function DatePill({ viewDate }: { viewDate: ViewDate }) {
  const { pathname, search } = useLocation();
  const [open, setOpen] = useState(false);
  const { date, today } = viewDate;
  const past = date !== null;
  const current = date ?? today;
  const hrefFor = (day: string) => pathForDate(pathname, search, day >= today ? null : day);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div
        role="group"
        aria-label="Date"
        className={cn(
          "control-surface pointer-events-auto flex h-8 items-center",
          past &&
            "border-selected-edge! text-selected-foreground [--control-fill:var(--selected-bg)]"
        )}
      >
        <PopoverTrigger
          aria-label={`Showing ${past ? formatLongDay(current) : "today"}. Choose a date`}
          className="control-focus flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs leading-none font-semibold whitespace-nowrap"
        >
          <History className="size-[0.9375rem]" aria-hidden />
          {past ? formatDay(current) : "Today"}
        </PopoverTrigger>
      </div>
      <PopoverContent
        align="end"
        sideOffset={8}
        aria-label="Go to a date"
        className="flex w-[min(18.75rem,calc(100vw-2rem))] flex-col gap-2.5"
      >
        <DatePicker
          key={current}
          viewDate={viewDate}
          hrefFor={hrefFor}
          onClose={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  );
}

/** The day selector and units menu that sit at the top right of every screen. */
export function HeaderControls({ viewDate }: { viewDate: ViewDate }) {
  const { preferences, setPreferences } = useAppState();
  return (
    <div className="flex shrink-0 items-center gap-2">
      <DatePill viewDate={viewDate} />
      <div className="pointer-events-auto">
        <PreferencesDropdown compact preferences={preferences} onChange={setPreferences} />
      </div>
    </div>
  );
}

type Screen = "favourites" | "map";

/** Where the two main screens are, keeping the day and the map's last place. */
function useScreenLinks(date: string | null) {
  const mapReturn = useMapReturn();
  return [
    {
      key: "favourites",
      label: "My stations",
      short: "Stations",
      to: favouritesPath({ date }),
      Icon: Star,
    },
    {
      key: "map",
      label: "Map",
      short: "Map",
      // Return to the station that was open when the map was last in front.
      to: mapPath(mapReturn, { view: mapReturn?.view, date }),
      Icon: MapIcon,
    },
  ] as const satisfies { key: Screen; label: string; short: string; to: string; Icon: unknown }[];
}

export function TabBar({
  active,
  date,
  className,
}: {
  active: Screen;
  date: string | null;
  className?: string;
}) {
  const tabs = useScreenLinks(date);
  return (
    <nav
      aria-label="Main"
      className={cn("control-surface pointer-events-auto flex items-center gap-1 p-1", className)}
    >
      {tabs.map(({ key, label, to, Icon }) => (
        <Link
          key={key}
          to={to}
          aria-current={key === active ? "page" : undefined}
          className={cn(
            "control-focus flex h-9 items-center gap-1.5 rounded-full px-4 text-compact leading-none font-semibold whitespace-nowrap",
            key === active
              ? "bg-selected text-selected-foreground ring-1 ring-selected-edge ring-inset"
              : "text-muted-foreground hover:bg-foreground/5"
          )}
        >
          <Icon className="size-4" aria-hidden />
          {label}
        </Link>
      ))}
    </nav>
  );
}

/** The tab bar floating at the bottom of a phone screen. Wider screens carry it in the header. */
export function BottomTabBar(props: { active: Screen; date: string | null }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom,0px))] z-30 flex justify-center md:hidden">
      <TabBar {...props} />
    </div>
  );
}

/**
 * Header for pages that scroll on a phone: brand or a back link on the left, controls
 * on the right. Wider screens have the side rail instead.
 */
export function PageHeader({ start, children }: { start: ReactNode; children: ReactNode }) {
  return (
    <header className="relative z-30 flex md:hidden items-center justify-between gap-2 px-4 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] pb-3 sm:px-6">
      {start}
      {children}
    </header>
  );
}

const railItem =
  "control-focus flex w-16 cursor-pointer flex-col items-center gap-1 rounded-2xl pt-2.5 pb-2 text-2xs leading-none";
const railIdle = "text-muted-foreground hover:bg-foreground/5 hover:text-foreground";
const railActive = "bg-selected text-selected-foreground ring-1 ring-selected-edge ring-inset";

/** The day being shown, at the foot of the rail. Opens the same calendar as the date pill. */
function RailDate({ viewDate }: { viewDate: ViewDate }) {
  const { pathname, search } = useLocation();
  const [open, setOpen] = useState(false);
  const { date, today } = viewDate;
  const past = date !== null;
  const current = date ?? today;
  const hrefFor = (day: string) => pathForDate(pathname, search, day >= today ? null : day);
  const [weekday, ...rest] = formatDay(current).split(" ");

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={`Showing ${past ? formatLongDay(current) : "today"}. Choose a date`}
        className={cn(railItem, past ? railActive : railIdle)}
      >
        <History className="size-5" aria-hidden />
        {past ? (
          <span className="flex flex-col items-center gap-0.5">
            <span>{weekday.replace(",", "")}</span>
            <span>{rest.join(" ")}</span>
          </span>
        ) : (
          "Today"
        )}
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="end"
        sideOffset={12}
        aria-label="Go to a date"
        className="flex w-[18.75rem] flex-col gap-2.5"
      >
        <DatePicker
          key={current}
          viewDate={viewDate}
          hrefFor={hrefFor}
          onClose={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  );
}

/**
 * The column down the left edge of a wide screen: the logo, the two screens, and
 * the day and units at the foot. Phones use the header and bottom tabs instead.
 */
export function SideRail({ active, viewDate }: { active: Screen; viewDate: ViewDate }) {
  const { preferences, setPreferences } = useAppState();
  const links = useScreenLinks(viewDate.date);
  return (
    <nav
      aria-label="Main"
      className="fixed inset-y-0 left-0 z-40 hidden w-(--rail-width) flex-col items-center gap-1.5 border-r bg-card pt-4 pb-3.5 md:flex"
    >
      <Link
        to={links[0].to}
        aria-label="Surf Pulse, my stations"
        className="control-focus mb-3 flex size-11 items-center justify-center rounded-2xl"
      >
        <BrandWave className="size-9" />
      </Link>
      {links.map(({ key, short, to, Icon }) => (
        <Link
          key={key}
          to={to}
          aria-current={key === active ? "page" : undefined}
          className={cn(railItem, key === active ? railActive : railIdle)}
        >
          <Icon className="size-5" aria-hidden />
          {short}
        </Link>
      ))}
      <div className="flex-1" />
      <RailDate viewDate={viewDate} />
      <PreferencesDropdown
        preferences={preferences}
        onChange={setPreferences}
        side="right"
        trigger={(unitSummary) => (
          <button
            type="button"
            aria-label={`Units: ${unitSummary}`}
            className={cn(railItem, railIdle)}
          >
            <Settings className="size-5" aria-hidden />
            Units
          </button>
        )}
      />
    </nav>
  );
}
