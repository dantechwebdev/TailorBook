// Pure money calculations — no React Native imports, unit-tested in test/.
// Amounts are plain numbers in the shop currency (naira by default).

export const DEFAULT_CURRENCY = '₦';

/**
 * Format an amount in the shop's chosen currency symbol (settings.currency).
 * Every money label in the app goes through here so changing currency in
 * Account/onboarding is honoured everywhere, not just in WhatsApp text.
 */
export function formatMoney(amount: number, currency: string = DEFAULT_CURRENCY): string {
  const symbol = (currency || DEFAULT_CURRENCY).trim() || DEFAULT_CURRENCY;
  const value = Number.isFinite(amount) ? amount : 0;
  const sign = value < 0 ? '-' : '';
  const grouped = Math.abs(value).toLocaleString('en-NG', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  // Letter symbols (KSh) read better with a space: "KSh 5,000".
  const gap = /[A-Za-z]$/.test(symbol) ? ' ' : '';
  return `${sign}${symbol}${gap}${grouped}`;
}

/** Parse a typed amount, tolerating any currency symbol/code and commas. */
export function parseMoneyAmount(text: string): number {
  const cleaned = String(text || '').replace(/[^0-9.\-]/g, '');
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Balance still owed on a job. Overpayment clamps to 0 (no negative debt). */
export function computeBalance(price: number, deposit: number): number {
  const p = Number.isFinite(price) ? price : 0;
  const d = Number.isFinite(deposit) ? deposit : 0;
  return Math.max(0, round2(p - d));
}

/** Amount actually collected so far on a job, derived from price - balance. */
export function computeCollected(price: number, balance: number): number {
  const p = Number.isFinite(price) ? price : 0;
  const b = Number.isFinite(balance) ? balance : 0;
  return Math.max(0, round2(p - b));
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export interface MoneyTotals {
  totalValue: number;
  collected: number;
  outstanding: number;
}

export function sumJobMoney(
  jobs: { price: number; balance: number }[]
): MoneyTotals {
  let totalValue = 0;
  let collected = 0;
  let outstanding = 0;
  for (const j of jobs) {
    totalValue += Number.isFinite(j.price) ? j.price : 0;
    collected += computeCollected(j.price, j.balance);
    outstanding += Math.max(0, Number.isFinite(j.balance) ? j.balance : 0);
  }
  return {
    totalValue: round2(totalValue),
    collected: round2(collected),
    outstanding: round2(outstanding),
  };
}
