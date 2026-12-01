import type { EngineState, StateStore } from '@kairos/contracts';

/** In-memory StateStore for tests: stores a deep copy, so later in-memory changes cannot leak into "disk". */
export class MemoryStore implements StateStore {
  private saved: EngineState | null;
  saveCount = 0;

  constructor(initial: EngineState | null = null) {
    this.saved = initial === null ? null : structuredClone(initial);
  }

  async save(state: EngineState): Promise<void> {
    this.saved = structuredClone(state);
    this.saveCount += 1;
  }

  async load(): Promise<EngineState | null> {
    return this.saved === null ? null : structuredClone(this.saved);
  }

  /** Last persisted state (test inspection). */
  peek(): EngineState | null {
    return this.saved;
  }
}
