import type { Clock, Ms } from '@kairos/contracts';

/** Injected clock (R-EVT-06). Replay and tests set it to each event's receivedAtMs; it never reads wall time. */
export class ManualClock implements Clock {
  constructor(private current: Ms) {}

  now(): Ms {
    return this.current;
  }

  /** Move to `ms`. Time never goes backwards (a programmer error in the caller). */
  set(ms: Ms): void {
    if (ms < this.current) throw new Error(`ManualClock cannot go backwards: ${ms} < ${this.current}`);
    this.current = ms;
  }

  advance(deltaMs: Ms): void {
    this.set(this.current + deltaMs);
  }
}
