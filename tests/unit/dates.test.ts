import { describe, expect, it } from "vitest";
import { addDays, daysInclusive, formatTimestamp, isValidDate, isValidTime, todayInIsrael } from "../../src/shared/dates";

describe("תאריכים לפי שעון ישראל", () => {
  it("קובע את היום הנוכחי לפי שעון חורף (UTC+2)", () => {
    expect(todayInIsrael(new Date("2026-01-15T21:59:00Z"))).toBe("2026-01-15");
    expect(todayInIsrael(new Date("2026-01-15T22:00:00Z"))).toBe("2026-01-16");
  });
  it("קובע את היום הנוכחי לפי שעון קיץ (UTC+3)", () => {
    expect(todayInIsrael(new Date("2026-07-15T20:59:00Z"))).toBe("2026-07-15");
    expect(todayInIsrael(new Date("2026-07-15T21:00:00Z"))).toBe("2026-07-16");
  });
  it("מציג חותמת UTC בשעון ישראל, לפני ואחרי המעבר לשעון קיץ (27.3.2026)", () => {
    expect(formatTimestamp("2026-03-26T10:00:00Z")).toContain("12:00");
    expect(formatTimestamp("2026-03-28T10:00:00Z")).toContain("13:00");
  });
  it("חשבון ימים אינו מושפע ממעבר שעון", () => {
    expect(addDays("2026-03-26", 2)).toBe("2026-03-28");
    expect(addDays("2026-10-24", 1)).toBe("2026-10-25");
    expect(daysInclusive("2026-03-25", "2026-03-29")).toBe(5);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
  it("דוחה תאריכים ושעות שאינם קיימים", () => {
    expect(isValidDate("2026-02-29")).toBe(false);
    expect(isValidDate("2028-02-29")).toBe(true);
    expect(isValidDate("2026-2-9")).toBe(false);
    expect(isValidTime("24:00")).toBe(false);
    expect(isValidTime("08:30")).toBe(true);
  });
});
