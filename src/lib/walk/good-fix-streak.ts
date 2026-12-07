import { ENGINE_MAX_ACCURACY_M } from "@/lib/walk/walk-cadence";

/** Engine-grade fixes in a row before the walk acts by itself (redraw, shortcut offer, stop arrival). */
export const GOOD_FIXES_BEFORE_ACTING = 3;

/**
 * Counts consecutive engine-grade fixes. A poor fix starts the count again. Automatic actions wait for
 * `settled`; an action the walker taps himself never asks.
 */
export class GoodFixStreak {
  private count = 0;

  record(accuracyM: number): void {
    this.count = accuracyM <= ENGINE_MAX_ACCURACY_M ? this.count + 1 : 0;
  }

  get settled(): boolean {
    return this.count >= GOOD_FIXES_BEFORE_ACTING;
  }

  reset(): void {
    this.count = 0;
  }
}
