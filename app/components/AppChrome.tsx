/**
 * The parts every screen shares: the brand, the day selector, the units menu
 * and the Favourites / Map tabs.
 */
import { useId, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { CalendarDays, Map as MapIcon, Star } from "lucide-react";
import { PreferencesDropdown } from "@/components/PreferencesDropdown";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAppState, useMapReturn } from "@/lib/app-state";
import { favouritesPath, mapPath, pathForDate } from "@/lib/urls";
import { cn } from "@/lib/utils";
import { formatDay, formatLongDay, shiftDate, type ViewDate } from "@/lib/view-date";

export function Brand({ date }: { date: string | null }) {
  // Two pages can be mounted at once, one of them hidden. A gradient defined in a
  // hidden page does not paint, so each logo needs its own.
  const gradientId = `brand-wave-${useId()}`;
  return (
    <Link
      to={favouritesPath({ date })}
      aria-label="Surf Pulse, my stations"
      className="control-surface control-focus pointer-events-auto flex h-8 shrink-0 items-center gap-2 pr-3 pl-1 text-lg leading-none font-bold whitespace-nowrap text-primary max-[23.5rem]:text-base"
    >
      <svg
        aria-hidden="true"
        className="size-6 shrink-0"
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
      Surf Pulse
    </Link>
  );
}

/** A calendar day as the date the calendar component works with, and back. */
/** The month and year dropdowns start where the imported history does. */
const OLDEST_DAY = "2021-12-01";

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
        captionLayout="dropdown"
        startMonth={calendarDate(OLDEST_DAY)}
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
          <CalendarDays className="size-[0.9375rem]" aria-hidden />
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

export function TabBar({
  active,
  date,
  className,
}: {
  active: "favourites" | "map";
  date: string | null;
  className?: string;
}) {
  const mapReturn = useMapReturn();
  const tabs: { key: typeof active; label: string; to: string; icon: ReactNode }[] = [
    {
      key: "favourites",
      label: "My stations",
      to: favouritesPath({ date }),
      icon: <Star className="size-4" aria-hidden />,
    },
    {
      key: "map",
      label: "Map",
      // Return to the station that was open when the map was last in front.
      to: mapPath(mapReturn, { view: mapReturn?.view, date }),
      icon: <MapIcon className="size-4" aria-hidden />,
    },
  ];
  return (
    <nav
      aria-label="Main"
      className={cn("control-surface pointer-events-auto flex items-center gap-1 p-1", className)}
    >
      {tabs.map(({ key, label, to, icon }) => (
        <Link
          key={key}
          to={to}
          // Start loading the screen as soon as a finger or pointer reaches the tab.
          prefetch="intent"
          aria-current={key === active ? "page" : undefined}
          className={cn(
            "control-focus flex h-9 items-center gap-1.5 rounded-full px-4 text-compact leading-none font-semibold whitespace-nowrap",
            key === active
              ? "bg-selected text-selected-foreground ring-1 ring-selected-edge ring-inset"
              : "text-muted-foreground hover:bg-foreground/5"
          )}
        >
          {icon}
          {label}
        </Link>
      ))}
    </nav>
  );
}

/** The tab bar floating at the bottom of a phone screen. Wider screens carry it in the header. */
export function BottomTabBar(props: { active: "favourites" | "map"; date: string | null }) {
  return (
    // Same distance above the safe area as the map's tab bar, so it holds still between screens.
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] z-30 flex justify-center md:hidden">
      <TabBar {...props} />
    </div>
  );
}

/** Header for pages that scroll: brand or a back link on the left, controls on the right. */
export function PageHeader({
  start,
  tabs,
  children,
}: {
  start: ReactNode;
  /** Shown in the middle of the header on wider screens. */
  tabs?: ReactNode;
  children: ReactNode;
}) {
  return (
    <header className="relative z-30 flex items-center justify-between gap-2 px-4 pt-[var(--header-top,calc(0.75rem+env(safe-area-inset-top,0px)))] pb-3 sm:px-6">
      {start}
      {tabs && <div className="hidden md:block">{tabs}</div>}
      {children}
    </header>
  );
}
