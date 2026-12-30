// Pure job-status pipeline — no React Native imports, unit-tested in test/.

export const JOB_STATUSES = [
  'Pending',
  'Cutting',
  'Sewing',
  'Finishing',
  'Ready',
  'Delivered',
] as const;

export type JobStatusName = (typeof JOB_STATUSES)[number];

export function isJobStatus(value: unknown): value is JobStatusName {
  return typeof value === 'string' && (JOB_STATUSES as readonly string[]).includes(value);
}

export function statusIndex(status: string): number {
  return (JOB_STATUSES as readonly string[]).indexOf(status);
}

/** Next status in the pipeline, or null when already Delivered/unknown. */
export function nextStatus(status: string): JobStatusName | null {
  const i = statusIndex(status);
  if (i < 0 || i >= JOB_STATUSES.length - 1) return null;
  return JOB_STATUSES[i + 1];
}

export function isTerminalStatus(status: string): boolean {
  return status === 'Delivered';
}

/** Progress 0..1 through the pipeline (Pending = 0, Delivered = 1). */
export function statusProgress(status: string): number {
  const i = statusIndex(status);
  if (i < 0) return 0;
  return i / (JOB_STATUSES.length - 1);
}
