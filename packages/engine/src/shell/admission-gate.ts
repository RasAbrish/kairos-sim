/**
 * Serial async boundary (R-ENT-06). Every state transition, including the awaited write-ahead save and
 * the awaited adapter submit, runs inside `runExclusive`, one at a time, in call order. A second
 * concurrent crossing therefore checks capacity only AFTER the first one's reservation is committed.
 */
export interface Gate {
  runExclusive<T>(fn: () => Promise<T>): Promise<T>;
}

/** Promise-chain mutex: each task starts when the previous one settles (success or failure). */
export class AdmissionGate implements Gate {
  private tail: Promise<void> = Promise.resolve();

  runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.tail.then(fn);
    // Keep the chain alive even if a task throws; the caller still sees the rejection via `result`.
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}

/**
 * TEST SEAM ONLY: no serialization. Used by T4-02 to prove the concurrency test detects the race
 * (with this gate two concurrent crossings both pass the quota check). Never used by the replay CLI.
 */
export class NoopGate implements Gate {
  runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    return fn();
  }
}
