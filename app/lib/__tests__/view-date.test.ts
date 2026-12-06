import {
  dayEnd,
  formatDay,
  localDate,
  monthGrid,
  noonWindow,
  parseViewDate,
  resolveViewDate,
  shiftDate,
  timeZoneFromCookie,
  zonedTime,
} from "../view-date";

const HALIFAX = "America/Halifax";

describe("timeZoneFromCookie", () => {
  it("reads the browser's zone from the tz cookie", () => {
    expect(timeZoneFromCookie("prefs=x; tz=America/Toronto")).toBe("America/Toronto");
  });

  it("falls back to Halifax when the cookie is missing or invalid", () => {
    expect(timeZoneFromCookie(null)).toBe(HALIFAX);
    expect(timeZoneFromCookie("tz=Not/AZone")).toBe(HALIFAX);
  });
});

describe("local dates", () => {
  it("uses the calendar date in the visitor's zone", () => {
    // 01:30 UTC on Dec 5 is still Dec 4 in Halifax (UTC-4).
    expect(localDate(Date.parse("2026-12-05T01:30:00Z"), HALIFAX)).toBe("2026-12-04");
    expect(localDate(Date.parse("2026-12-05T04:30:00Z"), HALIFAX)).toBe("2026-12-05");
  });

  it("finds local times on either side of a clock change", () => {
    expect(new Date(zonedTime("2026-12-04", 12, HALIFAX)).toISOString()).toBe(
      "2026-12-04T16:00:00.000Z"
    );
    expect(new Date(zonedTime("2026-07-04", 12, HALIFAX)).toISOString()).toBe(
      "2026-07-04T15:00:00.000Z"
    );
    // Clocks go back on Nov 1, 2026, so that day is 25 hours long.
    expect(dayEnd("2026-11-01", HALIFAX) - zonedTime("2026-11-01", 0, HALIFAX)).toBe(
      25 * 60 * 60 * 1000
    );
  });

  it("steps across months and years", () => {
    expect(shiftDate("2026-12-01", -1)).toBe("2026-11-30");
    expect(shiftDate("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("parseViewDate", () => {
  const today = "2026-12-05";

  it("accepts a day before today", () => {
    expect(parseViewDate("2026-12-04", today)).toBe("2026-12-04");
  });

  it("treats today, the future and anything malformed as live", () => {
    for (const value of [null, "", today, "2026-12-06", "2026-13-01", "2026-02-30", "yesterday"]) {
      expect(parseViewDate(value, today)).toBeNull();
    }
  });
});

describe("resolveViewDate", () => {
  const request = (url: string, cookie = "tz=America/Halifax") =>
    new Request(url, { headers: { Cookie: cookie } });

  it("reads the day from the address", () => {
    const now = new Date("2026-12-05T20:00:00Z");
    expect(resolveViewDate(request("https://x.test/map?date=2026-12-04"), now)).toEqual({
      today: "2026-12-05",
      date: "2026-12-04",
      timeZone: HALIFAX,
    });
    expect(resolveViewDate(request("https://x.test/map"), now).date).toBeNull();
  });

  it("compares against today in the visitor's zone", () => {
    // Just after midnight UTC it is still Dec 4 in Halifax, so Dec 4 is live.
    const now = new Date("2026-12-05T01:00:00Z");
    expect(resolveViewDate(request("https://x.test/?date=2026-12-04"), now).date).toBeNull();
  });
});

describe("past days", () => {
  it("takes readings from the hours leading up to just after noon", () => {
    const { noon, start, end } = noonWindow("2026-12-04", HALIFAX);
    expect(new Date(noon).toISOString()).toBe("2026-12-04T16:00:00.000Z");
    expect(start).toBe("2026-12-04T13:00:00.000Z");
    expect(end).toBe("2026-12-04T16:30:00.000Z");
  });

  it("ends a day's history at the next local midnight", () => {
    expect(new Date(dayEnd("2026-12-04", HALIFAX)).toISOString()).toBe("2026-12-05T04:00:00.000Z");
  });

  it("labels days without depending on the server's zone", () => {
    expect(formatDay("2026-12-04")).toBe("Fri, Dec 4");
  });
});

describe("monthGrid", () => {
  it("pads the weeks around the days of the month", () => {
    const weeks = monthGrid("2026-12-01");
    // December 2026 starts on a Tuesday.
    expect(weeks[0]).toEqual([
      null,
      null,
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
    ]);
    expect(weeks.at(-1)?.filter(Boolean)).toEqual([
      "2026-12-27",
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
    ]);
    expect(weeks.every((week) => week.length === 7)).toBe(true);
  });
});
