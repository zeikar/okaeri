/**
 * One tab at a time (docs/plan.md 3). The tab that entered holds the lease
 * and renews it every few seconds; every conversation route serves only the
 * holder, so a second tab can't open or close a session, or make her speak,
 * behind the first one's back. A second tab is told she is open elsewhere
 * and can take over.
 *
 * Taking and keeping are apart. Only an entry takes the lease, and an entry
 * starts a visit of its own; everything else only keeps it, and only for the
 * tab that last held it, even after it lapsed. So a tab whose timers a
 * browser froze or slowed can't wake up holding a visit another tab started
 * meanwhile: it finds the lease gone and is sent back to its entry screen.
 * A lease no longer renewed (a tab closed uncleanly) lapses, so the next
 * entry takes it without asking, and the lease lives in memory: after a
 * restart, the first tab to ask keeps it.
 */

/**
 * A lease not renewed for this long can be taken by an entry without asking.
 * Longer than a hidden tab's slowed timers (Chrome runs them once a minute),
 * so a live tab in the background still counts as open.
 */
export const LEASE_TTL_MS = 90_000;
export const LEASE_RENEW_MS = 5_000;

const TAB_ID = /^[A-Za-z0-9-]{1,64}$/;

/** A tab id as the browser makes it (a UUID), or null. */
export function tabIdOf(value: unknown): string | null {
  return typeof value === "string" && TAB_ID.test(value) ? value : null;
}

export class Lease {
  /** The tab that last took the lease; unset only before the first, after a start. */
  private last: string | undefined;
  /** Until when it is held; 0 once released. */
  private expiresAt = 0;

  constructor(
    private readonly now: () => number,
    private readonly ttlMs = LEASE_TTL_MS,
  ) {}

  /**
   * An entry: takes the lease when it is this tab's, free or lapsed, or when
   * `takeOver` is asked. Returns whether `tab` holds it now.
   */
  take(tab: string, takeOver = false): boolean {
    const held = this.last !== undefined && this.expiresAt > this.now();
    if (held && !takeOver && this.last !== tab) return false;
    this.last = tab;
    this.expiresAt = this.now() + this.ttlMs;
    return true;
  }

  /**
   * Any other request: renews the lease if `tab` was the last to take it,
   * lapsed or not; right after a start, the first tab to ask keeps it.
   * Returns whether `tab` holds it.
   */
  keep(tab: string): boolean {
    if (this.last !== undefined && this.last !== tab) return false;
    this.last = tab;
    this.expiresAt = this.now() + this.ttlMs;
    return true;
  }

  /** Whether `tab` was the last to take it; changes nothing. */
  isLast(tab: string): boolean {
    return this.last === tab;
  }

  /** The tab left: the next entry takes the lease without asking. */
  release(tab: string): void {
    if (this.last === tab) this.expiresAt = 0;
  }
}
