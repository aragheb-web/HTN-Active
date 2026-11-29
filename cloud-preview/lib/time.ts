// Time-zone aware helpers. All stored timestamps are UTC ISO strings; wall-clock
// rules (deadlines, lock, email) are expressed in the configured zone (Africa/Cairo)
// and converted through Intl so daylight saving is handled by the zone database.
import type { Settings } from "./types";

export const TZ = "Africa/Cairo";
const cache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string): Intl.DateTimeFormat {
  let f = cache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    cache.set(tz, f);
  }
  return f;
}

export interface Zoned {
  date: string; // YYYY-MM-DD in zone
  time: string; // HH:mm in zone
  seconds: string;
  offsetMin: number;
  offset: string; // +02:00
}
export function zoned(iso: string, tz: string = TZ): Zoned {
  const ms = Math.floor(Date.parse(iso) / 1000) * 1000;
  const parts = fmt(tz).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  const asUtc = Date.UTC(
    Number(get("year")),
    Number(get("month")) - 1,
    Number(get("day")),
    Number(get("hour")),
    Number(get("minute")),
    Number(get("second")),
  );
  const offsetMin = Math.round((asUtc - ms) / 60000);
  const abs = Math.abs(offsetMin);
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
    seconds: get("second"),
    offsetMin,
    offset: `${offsetMin < 0 ? "-" : "+"}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`,
  };
}
/** Wall-clock date+time in a zone -> UTC ISO instant. */
export function zonedToUtc(date: string, time: string, tz: string = TZ): string {
  const [y = 1970, m = 1, d = 1] = date.split("-").map(Number);
  const [h = 0, mi = 0] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let ts = guess - zoned(new Date(guess).toISOString(), tz).offsetMin * 60000;
  ts = guess - zoned(new Date(ts).toISOString(), tz).offsetMin * 60000;
  return new Date(ts).toISOString();
}
/** "2026-11-30 15:00 (+02:00)" */
export function stamp(iso: string | null | undefined, tz: string = TZ): string {
  if (!iso) return "—";
  const z = zoned(iso, tz);
  return `${z.date} ${z.time} (${z.offset})`;
}
export const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
export const isTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const toMin = (t: string) => {
  const [h = 0, m = 0] = t.split(":").map(Number);
  return h * 60 + m;
};
export const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
export const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

type Cal = Pick<Settings, "weekend" | "holidays" | "workdayOverrides">;
export function isWorkingDay(date: string, cal: Cal): boolean {
  if (cal.workdayOverrides.includes(date)) return true;
  if (cal.holidays.some((h) => h.date === date)) return false;
  return !cal.weekend.includes(weekday(date));
}
function step(date: string, cal: Cal, dir: 1 | -1): string {
  let d = date;
  for (let i = 0; i < 400; i++) {
    d = addDays(d, dir);
    if (isWorkingDay(d, cal)) return d;
  }
  return d;
}
/** First working day strictly after `date`. */
export const nextWorkingDay = (date: string, cal: Cal) => step(date, cal, 1);
/** Last working day strictly before `date`. */
export const prevWorkingDay = (date: string, cal: Cal) => step(date, cal, -1);
/** `date` itself when it is a working day, otherwise the next one. */
export const rollToWorkingDay = (date: string, cal: Cal) =>
  isWorkingDay(date, cal) ? date : nextWorkingDay(date, cal);

export interface Deadlines {
  planningDay: string;
  request: string;
  review: string;
  lock: string;
  email: string;
}
/** A plan for day P is prepared on the previous working day; all deadlines fall on that day. */
export function deadlines(planDate: string, s: Settings): Deadlines {
  const planningDay = prevWorkingDay(planDate, s);
  return {
    planningDay,
    request: zonedToUtc(planningDay, s.requestDeadline, s.tz),
    review: zonedToUtc(planningDay, s.reviewDeadline, s.tz),
    lock: zonedToUtc(planningDay, s.lockTime, s.tz),
    email: zonedToUtc(planningDay, s.emailTime, s.tz),
  };
}
export function countdown(ms: number): string {
  const neg = ms < 0;
  const t = Math.floor(Math.abs(ms) / 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(t / 3600);
  return `${neg ? "-" : ""}${pad(h)}:${pad(Math.floor((t % 3600) / 60))}:${pad(t % 60)}`;
}