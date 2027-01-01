// Consolidated job model — pure, unit-tested.
// A job is registered date + delivery date AND time + delivery type.
// No cutting/sewing timeline: urgency comes from the delivery clock,
// "Work done" relaxes it. Legacy stage statuses map safely:
// Cutting/Sewing/Finishing -> Started (still pending), Ready/Delivered stay.

export type DeliveryTimeChoice = 'morning' | 'afternoon' | 'evening' | 'exact';
export const DELIVERY_TIME_HOURS: Record<Exclude<DeliveryTimeChoice, 'exact'>, number> = {
  morning: 9, afternoon: 14, evening: 17,
};
export const DELIVERY_TIME_OPTIONS: { key: DeliveryTimeChoice; label: string }[] = [
  { key: 'morning', label: 'Morning' },
  { key: 'afternoon', label: 'Afternoon' },
  { key: 'evening', label: 'Evening' },
  { key: 'exact', label: 'Exact time' },
];

/** Parse stored delivery: ISO datetime, or legacy date-only = 9am morning. */
export function parseDeliveryDateTime(value: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((value || '').trim());
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 9, 0, 0, 0);
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

/** Combine a yyyy-mm-dd date with a time choice/hour into stored ISO. */
export function composeDelivery(dateOnly: string, choice: DeliveryTimeChoice, exactHour = 9): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOnly.trim());
  const base = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : parseDeliveryDateTime(dateOnly);
  const hour = choice === 'exact' ? exactHour : DELIVERY_TIME_HOURS[choice];
  base.setHours(hour, 0, 0, 0);
  return base.toISOString();
}

export function deliveryTimeChoiceOf(value: string): DeliveryTimeChoice {
  if (/^\d{4}-\d{2}-\d{2}$/.test((value || '').trim())) return 'morning';
  const h = parseDeliveryDateTime(value).getHours();
  if (h === 9) return 'morning';
  if (h === 14) return 'afternoon';
  if (h === 17) return 'evening';
  return 'exact';
}

export function deliveryTimeLabel(value: string): string {
  const d = parseDeliveryDateTime(value);
  const choice = deliveryTimeChoiceOf(value);
  const h = d.getHours(); const clock = `${h % 12 === 0 ? 12 : h % 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  if (choice === 'exact') return clock;
  return `${choice[0].toUpperCase()}${choice.slice(1)} · ${clock}`;
}

export function deliveryDayLabel(value: string, now = new Date()): string {
  const d = parseDeliveryDateTime(value);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(now)) / 86400000);
  const date = d.toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' });
  if (diff < 0) return `${date} · overdue`;
  if (diff === 0) return `Today · ${date}`;
  if (diff === 1) return `Tomorrow · ${date}`;
  return date;
}

export type JobDisplayState = 'Pending' | 'Started' | 'Ready' | 'Delivered';
export function jobDisplayState(status: string): JobDisplayState {
  if (status === 'Ready') return 'Ready';
  if (status === 'Delivered') return 'Delivered';
  if (status === 'Cutting' || status === 'Sewing' || status === 'Finishing') return 'Started';
  return 'Pending';
}
export const isPendingJob = (status: string) => jobDisplayState(status) === 'Pending' || jobDisplayState(status) === 'Started';
export const isDoneJob = (status: string) => !isPendingJob(status);

export interface JobLike { id: string; deliveryDate: string; status: string; createdAt?: string }
export function sortByDelivery<T extends JobLike>(jobs: T[]): T[] {
  return [...jobs].sort((a, b) =>
    parseDeliveryDateTime(a.deliveryDate).getTime() - parseDeliveryDateTime(b.deliveryDate).getTime()
    || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}
export const pendingByDelivery = <T extends JobLike>(jobs: T[]): T[] =>
  sortByDelivery(jobs.filter((j) => isPendingJob(j.status)));

/** Daily digest popup: top 3 + "+N more". */
export function digestLines<T extends JobLike & { customerName: string; outfitType: string }>(
  jobs: T[], now = new Date()
): { title: string; body: string; top: T[]; more: number } {
  const pending = pendingByDelivery(jobs);
  const top = pending.slice(0, 3);
  const more = Math.max(0, pending.length - 3);
  const lines = top.map((j) =>
    `${j.customerName.split(' ')[0]}'s ${j.outfitType} · ${deliveryDayLabel(j.deliveryDate, now)} ${deliveryTimeLabel(j.deliveryDate)}`);
  if (more > 0) lines.push(`+${more} more — tap to see all`);
  return {
    title: pending.length === 1 ? '1 job pending' : `${pending.length} jobs pending`,
    body: lines.join('\n'), top, more,
  };
}

// ─── Per-day boost: frequency for THAT DAY alone, resets next day ──────────
export type BoostFrequency = 'every_30m' | 'every_hour' | 'every_2_hours' | 'every_3_hours' | 'twice_today';
export const BOOST_OPTIONS: { key: BoostFrequency; label: string; minutes: number }[] = [
  { key: 'every_30m', label: 'Every 30 minutes', minutes: 30 },
  { key: 'every_hour', label: 'Every hour', minutes: 60 },
  { key: 'every_2_hours', label: 'Every 2 hours', minutes: 120 },
  { key: 'every_3_hours', label: 'Every 3 hours', minutes: 180 },
  { key: 'twice_today', label: 'Twice today', minutes: 360 },
];
export interface JobBoost { date: string; frequency: BoostFrequency }
export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function parseBoosts(raw: unknown): Record<string, JobBoost> {
  if (typeof raw !== 'string' || !raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, JobBoost> = {};
    for (const [id, v] of Object.entries(parsed as Record<string, any>)) {
      if (v && typeof v.date === 'string' && BOOST_OPTIONS.some((o) => o.key === v.frequency)) {
        out[id] = { date: v.date, frequency: v.frequency };
      }
    }
    return out;
  } catch { return {}; }
}
/** Boost active only on its chosen day; stale boosts are dropped. */
export function activeBoosts(raw: unknown, now = new Date()): Record<string, JobBoost> {
  const today = dayKey(now);
  return Object.fromEntries(Object.entries(parseBoosts(raw)).filter(([, b]) => b.date === today));
}
export function boostLabel(frequency: BoostFrequency): string {
  return BOOST_OPTIONS.find((o) => o.key === frequency)?.label ?? 'Boosted today';
}

/** Boost fire times remaining today, inside quiet-hours bounds. */
export function planBoostTimes(frequency: BoostFrequency, now: Date, quietStart = 21, quietEnd = 7): Date[] {
  const minutes = BOOST_OPTIONS.find((o) => o.key === frequency)?.minutes ?? 60;
  const end = new Date(now); end.setHours(quietStart === quietEnd ? 21 : quietStart, 0, 0, 0);
  const times: Date[] = [];
  let t = new Date(now.getTime() + minutes * 60000);
  t.setMinutes(Math.ceil(t.getMinutes() / 5) * 5, 0, 0);
  while (t.getTime() < end.getTime() && times.length < 24) {
    if (t.getHours() >= quietEnd || quietStart === quietEnd) times.push(new Date(t));
    t = new Date(t.getTime() + minutes * 60000);
  }
  return times;
}

// ─── Daily alert switch, pause, non-working days ───────────────────────────
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function parseWorkDays(raw: unknown): string[] {
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (Array.isArray(v) && v.length) return v.filter((d) => DAY_NAMES.includes(d));
  } catch { /* fall through */ }
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
}
export interface DailyAlertPrefs {
  enabled: boolean;
  /** Pause daily alert through this yyyy-mm-dd (inclusive), or null. */
  pauseUntil: string | null;
  workDays: string[];
}
export function dailyAlertAllowed(date: Date, prefs: DailyAlertPrefs): boolean {
  if (!prefs.enabled) return false;
  if (prefs.pauseUntil && dayKey(date) <= prefs.pauseUntil) return false;
  return prefs.workDays.includes(DAY_NAMES[date.getDay()]);
}
export function pauseUntilFromDays(days: number, now = new Date()): string {
  const d = new Date(now); d.setDate(d.getDate() + days - 1);
  return dayKey(d);
}
