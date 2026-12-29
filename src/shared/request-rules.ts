import { LIMITS, type RequestType } from "./constants";
import { addDays, daysInclusive, isValidDate, isValidTime } from "./dates";

/**
 * fromTime/toTime מתארים את פרק הזמן שבו המשתמש לא יהיה:
 *  - איחור: toTime = שעת ההגעה הצפויה
 *  - יציאה מוקדמת: fromTime = שעת היציאה המבוקשת
 *  - היעדרות של יום אחד: שני השדות, או אף אחד מהם (יום מלא)
 */
export interface RequestInput {
  type: RequestType;
  startDate: string;
  endDate: string;
  fromTime: string | null;
  toTime: string | null;
  reason: string;
}

export type FieldErrors = Partial<Record<keyof RequestInput, string>>;

export const isSingleDayType = (type: RequestType) => type === "late" || type === "early_leave";
export const allowsPast = (type: RequestType) => type !== "vacation" && type !== "early_leave";

/** מסיר שדות שאינם רלוונטיים לסוג הבקשה, כדי שלא יישמר מידע סותר */
export function normalizeRequest(input: RequestInput): RequestInput {
  const { type } = input;
  const endDate = isSingleDayType(type) ? input.startDate : input.endDate;
  const partialDay = type === "absence" && input.startDate === endDate;
  return {
    type,
    startDate: input.startDate,
    endDate,
    fromTime: type === "early_leave" || partialDay ? input.fromTime || null : null,
    toTime: type === "late" || partialDay ? input.toTime || null : null,
    reason: input.reason.trim(),
  };
}

/** כללי העסק, משותפים לטופס ולשרת. השרת הוא הקובע. */
export function validateRequest(
  input: RequestInput,
  today: string,
  previousStart?: string,
): FieldErrors {
  const errors: FieldErrors = {};
  const { type, startDate, endDate, fromTime, toTime, reason } = input;

  if (!isValidDate(startDate)) errors.startDate = "יש לבחור תאריך תקין";
  // בעריכה, תאריך שכבר נשמר נשאר תקף גם אם בינתיים עבר
  else if (startDate !== previousStart) {
    const earliest = allowsPast(type) ? addDays(today, -LIMITS.daysBack) : today;
    if (startDate < earliest)
      errors.startDate = allowsPast(type)
        ? `אפשר לדווח עד ${LIMITS.daysBack} ימים אחורה`
        : "אי אפשר לבחור תאריך שכבר עבר";
    else if (startDate > addDays(today, LIMITS.daysAhead))
      errors.startDate = "אפשר להגיש עד שנה קדימה";
  }

  if (!isValidDate(endDate)) errors.endDate = "יש לבחור תאריך תקין";
  else if (!errors.startDate) {
    if (endDate < startDate) errors.endDate = "תאריך הסיום מוקדם מתאריך ההתחלה";
    else if (daysInclusive(startDate, endDate) > LIMITS.maxRangeDays)
      errors.endDate = `אפשר להגיש עד ${LIMITS.maxRangeDays} ימים בבקשה אחת`;
  }

  if (fromTime && !isValidTime(fromTime)) errors.fromTime = "יש להזין שעה תקינה";
  if (toTime && !isValidTime(toTime)) errors.toTime = "יש להזין שעה תקינה";
  if (type === "late" && !toTime) errors.toTime = "יש להזין שעת הגעה צפויה";
  if (type === "early_leave" && !fromTime) errors.fromTime = "יש להזין שעת יציאה מבוקשת";
  if (type === "absence") {
    if (fromTime && !toTime) errors.toTime = "יש להזין גם שעת סיום, או להשאיר את שתיהן ריקות";
    else if (toTime && !fromTime)
      errors.fromTime = "יש להזין גם שעת התחלה, או להשאיר את שתיהן ריקות";
    else if (fromTime && toTime && fromTime >= toTime)
      errors.toTime = "שעת הסיום צריכה להיות אחרי שעת ההתחלה";
  }

  // במחלה הסיבה רשות: אין צורך לאסוף מידע רפואי
  if (type !== "sick" && reason.length < LIMITS.reasonMin) errors.reason = "יש לכתוב סיבה קצרה";
  else if (reason.length > LIMITS.reasonMax) errors.reason = `עד ${LIMITS.reasonMax} תווים`;

  return errors;
}

export function describeTimes(r: Pick<RequestInput, "type" | "fromTime" | "toTime">): string | null {
  if (r.type === "late" && r.toTime) return `הגעה צפויה ב־${r.toTime}`;
  if (r.type === "early_leave" && r.fromTime) return `יציאה ב־${r.fromTime}`;
  if (r.fromTime && r.toTime) return `בין ${r.fromTime} ל־${r.toTime}`;
  return null;
}
