import { describe, expect, it } from "vitest";
import { normalizeRequest, validateRequest, type RequestInput } from "../../src/shared/request-rules";

const today = "2026-06-10";
const base: RequestInput = {
  type: "vacation",
  startDate: "2026-06-11",
  endDate: "2026-06-12",
  fromTime: null,
  toTime: null,
  reason: "סיבה",
};
const errors = (o: Partial<RequestInput>, previous?: string) =>
  Object.keys(validateRequest(normalizeRequest({ ...base, ...o }), today, previous));

describe("כללי בקשה", () => {
  it("מקבל בקשה תקינה", () => expect(errors({})).toEqual([]));
  it("איחור מחייב שעת הגעה ויציאה מוקדמת מחייבת שעת יציאה", () => {
    expect(errors({ type: "late" })).toEqual(["toTime"]);
    expect(errors({ type: "late", toTime: "09:30" })).toEqual([]);
    expect(errors({ type: "early_leave" })).toEqual(["fromTime"]);
    expect(errors({ type: "early_leave", fromTime: "14:00" })).toEqual([]);
  });
  it("חופשה אינה בדיעבד, מחלה כן ועד 30 יום", () => {
    expect(errors({ startDate: "2026-06-09" })).toEqual(["startDate"]);
    expect(errors({ type: "sick", startDate: "2026-06-09" })).toEqual([]);
    expect(errors({ type: "sick", startDate: "2026-05-10", endDate: "2026-05-11" })).toEqual(["startDate"]);
  });
  it("עריכה אינה נחסמת בגלל תאריך התחלה שכבר נשמר ועבר", () => {
    expect(errors({ startDate: "2026-06-09" }, "2026-06-09")).toEqual([]);
  });
  it("דוחה טווח הפוך, טווח ארוך מדי וסיבה חסרה", () => {
    expect(errors({ endDate: "2026-06-10" })).toEqual(["endDate"]);
    expect(errors({ endDate: "2026-12-10" })).toEqual(["endDate"]);
    expect(errors({ reason: "  " })).toEqual(["reason"]);
  });
  it("במחלה הסיבה רשות", () => expect(errors({ type: "sick", reason: "" })).toEqual([]));
  it("היעדרות חלקית: שתי שעות, בסדר הנכון", () => {
    const day = { type: "absence", endDate: "2026-06-11" } as const;
    expect(errors({ ...day, fromTime: "10:00" })).toEqual(["toTime"]);
    expect(errors({ ...day, fromTime: "12:00", toTime: "10:00" })).toEqual(["toTime"]);
    expect(errors({ ...day, fromTime: "10:00", toTime: "12:00" })).toEqual([]);
  });
  it("מנקה שדות שאינם רלוונטיים לסוג", () => {
    expect(normalizeRequest({ ...base, fromTime: "10:00", toTime: "12:00" })).toMatchObject({ fromTime: null, toTime: null });
    expect(normalizeRequest({ ...base, type: "late", toTime: "10:00" }).endDate).toBe(base.startDate);
  });
});
