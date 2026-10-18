import { describe, expect, it } from "vitest";
import {
  businessDay,
  dateToDay,
  dayToDate,
  formatDay,
  formatInstant,
  isIsoDay,
  startOfBusinessDay,
} from "./dates";

describe("business days (Asia/Colombo, D-14)", () => {
  it("uses the Colombo calendar day, not UTC", () => {
    // 20:00 UTC on 17 Oct is 01:30 on 18 Oct in Colombo (UTC+05:30).
    expect(businessDay(new Date("2026-10-17T20:00:00Z"))).toBe("2026-10-18");
    expect(businessDay(new Date("2026-10-17T18:00:00Z"))).toBe("2026-10-17");
  });

  it("validates YYYY-MM-DD days", () => {
    expect(isIsoDay("2026-10-18")).toBe(true);
    expect(isIsoDay("2028-02-29")).toBe(true);
    expect(isIsoDay("2026-02-29")).toBe(false);
    expect(isIsoDay("2026-13-01")).toBe(false);
    expect(isIsoDay("2026-1-01")).toBe(false);
    expect(isIsoDay("18/10/2026")).toBe(false);
  });

  it("round-trips date columns", () => {
    expect(dateToDay(dayToDate("2026-10-18"))).toBe("2026-10-18");
  });

  it("starts a Colombo day at 18:30 UTC the day before", () => {
    expect(startOfBusinessDay("2026-10-18").toISOString()).toBe("2026-10-17T18:30:00.000Z");
  });

  it("formats days and instants for display", () => {
    expect(formatDay("2026-10-18")).toBe("Oct 18, 2026");
    expect(formatInstant("2026-10-17T20:00:00Z")).toMatch(/^Oct 18, 2026, 1:30\sAM$/);
  });
});
