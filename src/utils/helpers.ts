import { format, isToday, isPast, isTomorrow, differenceInDays, parseISO } from 'date-fns';
import { AVATAR_COLORS } from '../constants/theme';
import { uuidv7 } from '../services/sync/syncLogic';
import { formatMoney, parseMoneyAmount } from './money';

// ─── ID Generation ─────────────────────────────────────────────────────────────
// UUIDv7: time-ordered and globally unique, so records created on this phone
// can later live in an account without renumbering. Older ids stay as they
// are; nothing rewrites them.

export function generateId(): string {
  return uuidv7();
}

// ─── Date Helpers ─────────────────────────────────────────────────────────────

export function formatDeliveryDate(dateStr: string): string {
  try {
    const date = parseISO(dateStr);
    if (isToday(date)) return 'Today';
    if (isTomorrow(date)) return 'Tomorrow';
    return format(date, 'dd MMM yyyy');
  } catch {
    return dateStr;
  }
}

export function formatDateTime(dateStr: string): string {
  try {
    return format(parseISO(dateStr), 'dd MMM yyyy, h:mm a');
  } catch {
    return dateStr;
  }
}

export function formatDate(dateStr: string): string {
  try {
    return format(parseISO(dateStr), 'dd MMM yyyy');
  } catch {
    return dateStr;
  }
}

export function formatShortDate(dateStr: string): string {
  try {
    return format(parseISO(dateStr), 'dd MMM');
  } catch {
    return dateStr;
  }
}

export function getDeliveryUrgency(dateStr: string): 'overdue' | 'today' | 'soon' | 'normal' {
  try {
    const date = parseISO(dateStr);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (isPast(date) && !isToday(date)) return 'overdue';
    if (isToday(date)) return 'today';

    const daysUntil = differenceInDays(date, today);
    if (daysUntil <= 3) return 'soon';
    return 'normal';
  } catch {
    return 'normal';
  }
}

export function getDaysUntilDelivery(dateStr: string): number {
  try {
    const date = parseISO(dateStr);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return differenceInDays(date, today);
  } catch {
    return 0;
  }
}

export function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function getTodayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getDateISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysISO(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return getDateISO(date);
}

// ─── Money Helpers ────────────────────────────────────────────────────────────

/**
 * Money label in the shop's chosen currency. The name is historical —
 * pass settings.currency; omitting it falls back to naira.
 */
export function formatNaira(amount: number, currency?: string): string {
  return formatMoney(amount, currency);
}

export { formatMoney };

export function parseNaira(text: string): number {
  return parseMoneyAmount(text);
}

// ─── Name Helpers ─────────────────────────────────────────────────────────────

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

export function getAvatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export function getFirstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0];
}

// ─── Phone Helpers ────────────────────────────────────────────────────────────

export function formatPhone(phone: string): string {
  const cleaned = phone.replace(/\D/g, '');
  if (cleaned.length === 11) {
    return `${cleaned.slice(0, 4)} ${cleaned.slice(4, 7)} ${cleaned.slice(7)}`;
  }
  return phone;
}

// ─── Validation ───────────────────────────────────────────────────────────────

export function isValidPhone(phone: string): boolean {
  const cleaned = phone.replace(/\D/g, '');
  return cleaned.length >= 10 && cleaned.length <= 15;
}

export function isValidName(name: string): boolean {
  return name.trim().length >= 2;
}

// ─── Storage Helpers ──────────────────────────────────────────────────────────

