// Pure money calculations — no React Native imports, unit-tested in test/.
// Amounts are plain numbers in the shop currency (naira by default).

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
  jobs: Array<{ price: number; balance: number }>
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
