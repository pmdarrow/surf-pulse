/**
 * The parts every screen shares: the brand, the day selector, the units menu
 * and the Favourites / Map tabs.
 */
import { useId, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { CalendarDays, ChevronLeft, ChevronRight, Map as MapIcon, Star } from "lucide-react";
import { PreferencesDropdown } from "@/components/PreferencesDropdown";
import { useAppState, useMapReturn } from "@/lib/app-state";
import { favouritesPath, mapPath, pathForDate } from "@/lib/urls";
import { cn } from "@/lib/utils";
import {
  formatDay,
  formatLongDay,
  formatMonth,
  monthGrid,
  shiftDate,
  shiftMonth,
  type ViewDate,
} from "@/lib/view-date";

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
            <stop offset="0%" stopColor="#22d3ee" />
            <stop offset="100%" stopColor="#0891b2" />
          </linearGradient>
        </defs>
        <path d="M4 18 Q8 12, 12 16 T20 14 T28 16" strokeWidth="3" />
        <path d="M4 22 Q8 16, 12 20 T20 18 T28 20" strokeWidth="2.5" opacity="0.7" />
      </svg>
      Surf Pulse
    </Link>
  );
}

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

function DatePicker({
  viewDate,
  hrefFor,
  onClose,
}: {
  viewDate: ViewDate;
  hrefFor: (date: string) => string;
  onClose: () => void;
}) {
  const { today } = viewDate;
  const selected = viewDate.date ?? today;
  const [month, setMonth] = useState(`${selected.slice(0, 7)}-01`);
  const atCurrentMonth = month.slice(0, 7) >= today.slice(0, 7);
  const quick: [string, string][] = [
    ["Today", today],
    ["Yesterday", shiftDate(today, -1)],
    ["Last week", shiftDate(today, -7)],
  ];
  const monthButton =
    "control-interaction control-focus flex size-8 items-center justify-center rounded-full border border-border";

  return (
    <>
      <button
        type="button"
        aria-label="Close date picker"
        className="fixed inset-0 z-40 cursor-default"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-label="Go to a date"
        className="absolute top-10 right-0 z-50 flex w-[min(18.75rem,calc(100vw-2rem))] flex-col gap-2.5 rounded-[0.875rem] border bg-popover p-3 text-popover-foreground shadow-[0_4px_6px_-1px_rgb(0_0_0/0.1),0_10px_24px_-4px_rgb(15_23_42/0.18)]"
      >
        <div className="flex gap-2">
          {quick.map(([label, date]) => (
            <Link
              key={label}
              to={hrefFor(date)}
              onClick={onClose}
              aria-current={date === selected ? "date" : undefined}
              className={cn(
                "control-focus flex h-8 items-center rounded-full border px-3 text-xs font-semibold whitespace-nowrap",
                date === selected
                  ? "border-cyan-200 bg-cyan-100 text-cyan-800"
                  : "border-border bg-card hover:bg-muted"
              )}
            >
              {label}
            </Link>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <h2 className="flex-1 pl-1 text-sm leading-5 font-semibold">{formatMonth(month)}</h2>
          <button
            type="button"
            aria-label="Previous month"
            className={monthButton}
            onClick={() => setMonth(shiftMonth(month, -1))}
          >
            <ChevronLeft className="size-4" />
          </button>
          <button
            type="button"
            aria-label="Next month"
            disabled={atCurrentMonth}
            className={monthButton}
            onClick={() => setMonth(shiftMonth(month, 1))}
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
        <div className="grid grid-cols-7 text-center text-[0.8125rem]">
          {WEEKDAYS.map((day, index) => (
            <span
              key={index}
              aria-hidden
              className="flex h-7 items-center justify-center text-[0.6875rem] font-semibold text-muted-foreground"
            >
              {day}
            </span>
          ))}
          {monthGrid(month)
            .flat()
            .map((date, index) => {
              if (!date) return <span key={index} />;
              const day = Number(date.slice(8));
              const cell = "mx-auto flex size-9 items-center justify-center rounded-full";
              if (date > today) {
                return (
                  <span key={date} className={cn(cell, "text-muted-foreground/50")}>
                    {day}
                  </span>
                );
              }
              return (
                <Link
                  key={date}
                  to={hrefFor(date)}
                  onClick={onClose}
                  aria-label={`${formatLongDay(date)}${date === today ? ", today" : ""}`}
                  aria-current={date === selected ? "date" : undefined}
                  className={cn(
                    cell,
                    "control-focus font-semibold",
                    date === selected
                      ? "bg-cyan-100 text-cyan-800 shadow-[inset_0_0_0_1px_var(--color-cyan-200)]"
                      : "hover:bg-muted",
                    date === today && date !== selected && "shadow-[inset_0_0_0_1px_var(--border)]"
                  )}
                >
                  {day}
                </Link>
              );
            })}
        </div>
      </div>
    </>
  );
}

/**
 * The day being shown, with arrows to step a day at a time and a calendar for
 * anything further back. The day lives in the address, so every screen keeps it.
 */
export function DatePill({ viewDate }: { viewDate: ViewDate }) {
  const { pathname, search } = useLocation();
  const [open, setOpen] = useState(false);
  const { date, today } = viewDate;
  const past = date !== null;
  const current = date ?? today;
  const hrefFor = (day: string) => pathForDate(pathname, search, day >= today ? null : day);
  const arrow = "control-focus flex h-8 w-7 items-center justify-center rounded-full";

  return (
    <div
      className="pointer-events-auto relative"
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
      }}
    >
      <div
        role="group"
        aria-label="Date"
        className={cn(
          "control-surface flex h-8 items-center",
          past && "border-cyan-200! text-cyan-800 [--control-fill:var(--color-cyan-100)]"
        )}
      >
        <Link
          to={hrefFor(shiftDate(current, -1))}
          aria-label="Previous day"
          className={arrow}
          preventScrollReset
        >
          <ChevronLeft className="size-4" />
        </Link>
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={`Showing ${past ? formatLongDay(current) : "today"}. Choose a date`}
          className="control-focus flex h-8 cursor-pointer items-center gap-1.5 rounded-full text-xs leading-none font-semibold whitespace-nowrap"
          onClick={() => setOpen(!open)}
        >
          <CalendarDays className="size-[0.9375rem]" aria-hidden />
          {past ? formatDay(current) : "Today"}
        </button>
        {past ? (
          <Link
            to={hrefFor(shiftDate(current, 1))}
            aria-label="Next day"
            className={arrow}
            preventScrollReset
          >
            <ChevronRight className="size-4" />
          </Link>
        ) : (
          <span aria-hidden className={cn(arrow, "opacity-30")}>
            <ChevronRight className="size-4" />
          </span>
        )}
      </div>
      {open && (
        <DatePicker
          key={current}
          viewDate={viewDate}
          hrefFor={hrefFor}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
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
          aria-current={key === active ? "page" : undefined}
          className={cn(
            "control-focus flex h-9 items-center gap-1.5 rounded-full px-4 text-[0.8125rem] leading-none font-semibold whitespace-nowrap",
            key === active
              ? "bg-cyan-100 text-cyan-800 shadow-[inset_0_0_0_1px_var(--color-cyan-200)]"
              : "text-slate-600 hover:bg-foreground/5"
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
    <div className="pointer-events-none fixed inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom,0px))] z-30 flex justify-center md:hidden">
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
    <header className="relative z-30 flex items-center justify-between gap-2 px-4 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] pb-3 sm:px-6">
      {start}
      {tabs && <div className="hidden md:block">{tabs}</div>}
      {children}
    </header>
  );
}
