// Trip clock: everything on screen uses Las Vegas time (America/Los_Angeles).
// A test offset (settings, admin only) lets us rehearse a trip day before departure.

export const TZ = "America/Los_Angeles";
export const TRIP_YEAR = 2027;
export const TRIP_FIRST = "1/5";
export const TRIP_LAST = "1/9";

let offsetMs = Number(localStorage.getItem("clockOffset") || 0);

export function setClockOffset(ms: number) {
  offsetMs = ms;
  if (ms) localStorage.setItem("clockOffset", String(ms));
  else localStorage.removeItem("clockOffset");
}

export function nowMs() {
  return Date.now() + offsetMs;
}

const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  hourCycle: "h23",
});

export interface LvNow {
  year: number;
  date: string; // "1/7"
  minutes: number; // minutes since local midnight
}

export function lvNow(ms = nowMs()): LvNow {
  const parts = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return {
    year: Number(parts.year),
    date: `${Number(parts.month)}/${Number(parts.day)}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

export function toMinutes(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function hhmm(minutes: number) {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

const DOW = ["일", "월", "화", "수", "목", "금", "토"];
export function dow(date: string) {
  const [m, d] = date.split("/").map(Number);
  return DOW[new Date(Date.UTC(TRIP_YEAR, m - 1, d)).getUTCDay()];
}

export function dateLabel(date: string) {
  return `${date}(${dow(date)})`;
}

/** Order of "m/d" strings within the trip year. */
export function dateKey(date: string) {
  const [m, d] = date.split("/").map(Number);
  return m * 100 + d;
}

/** The trip starts 1/5 00:00 in Las Vegas (the relay uses the same moment). */
export const TRIP_START = Date.UTC(TRIP_YEAR, 0, 5, 8);
/** Made while trying the app out before the trip: it counts until the trip starts, and never after.
 *  Real clock on both sides, so a rehearsal with the admin's test offset still works. */
export const isRehearsal = (at: number | undefined, now = Date.now()) => !!at && at < TRIP_START && now >= TRIP_START;

export function isTripDay(n: LvNow) {
  return n.year === TRIP_YEAR && dateKey(n.date) >= dateKey(TRIP_FIRST) && dateKey(n.date) <= dateKey(TRIP_LAST);
}

/** Korean phrase for a duration: "2시간 5분", "40분". */
export function spanText(mins: number) {
  if (mins < 60) return `${mins}분`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}시간 ${m}분` : `${h}시간`;
}

/** Last return shuttle (CES Route 3): Wed-Fri 18:30, Sat 16:30. */
export function lastShuttle(date: string) {
  return dow(date) === "토" ? toMinutes("16:30") : toMinutes("18:30");
}
