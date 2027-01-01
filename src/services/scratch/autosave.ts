// Latest-value autosave for the Scratch Pad editor — pure, unit-tested.
//
// The bug this prevents: a debounced save captured the note as it was when
// the timer was set (or a stale React closure), so the final edit — e.g.
// the last invoice amount typed — was persisted one edit behind, and
// closing the note then saw "not dirty" and never saved it.
//
// Here every edit replaces `latest` synchronously and bumps a generation.
// A save always writes the newest snapshot, and only clears the dirty flag
// when no newer edit landed while the write was in flight.

export interface LatestSaver<T> {
  /** Record an edit. Returns the generation of this edit. */
  edit: (value: T) => number;
  /** Newest snapshot, or undefined before the first edit/reset. */
  latest: () => T | undefined;
  /** True when the newest snapshot has not been saved yet. */
  isDirty: () => boolean;
  /**
   * Save the newest snapshot now (timer fire or editor close).
   * Resolves true when everything up to the newest edit is saved.
   */
  flush: () => Promise<boolean>;
  /** Forget state (opening a different note). */
  reset: (value?: T) => void;
}

export function createLatestSaver<T>(
  save: (value: T) => Promise<void>,
): LatestSaver<T> {
  let current: T | undefined;
  let generation = 0;
  let savedGeneration = 0;
  let inFlight: Promise<'saved' | 'stale' | 'error'> | null = null;

  const flush = async (): Promise<boolean> => {
    if (current === undefined || savedGeneration >= generation) return true;
    if (inFlight) {
      // A write is running; wait for it, then save anything newer.
      const result = await inFlight.catch(() => 'error' as const);
      if (result === 'error') return false;
      return flush();
    }
    const snapshot = current;
    const snapshotGeneration = generation;
    inFlight = (async () => {
      try {
        await save(snapshot);
        // Only mark saved up to the snapshot we actually wrote; edits that
        // arrived during the write stay dirty for the next flush.
        savedGeneration = Math.max(savedGeneration, snapshotGeneration);
        return savedGeneration >= generation ? 'saved' : 'stale';
      } catch {
        return 'error';
      } finally {
        inFlight = null;
      }
    })();
    const result = await inFlight;
    // An edit landed mid-write: persist it too before reporting done, so
    // "close the editor" can never strand the final keystroke. A failed
    // write stays dirty and is reported, never retried in a loop.
    if (result === 'stale') return flush();
    return result === 'saved';
  };

  return {
    edit: (value) => {
      current = value;
      generation += 1;
      return generation;
    },
    latest: () => current,
    isDirty: () => current !== undefined && savedGeneration < generation,
    flush,
    reset: (value) => {
      current = value;
      generation = 0;
      savedGeneration = 0;
      inFlight = null;
    },
  };
}
