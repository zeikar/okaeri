import { describe, expect, it } from "vitest";

import { Lease, LEASE_TTL_MS, tabIdOf } from "./lease";

function make() {
  const clock = { now: 0 };
  return { clock, lease: new Lease(() => clock.now) };
}

describe("Lease", () => {
  it("is taken at an entry, kept by its tab, and refused to another", () => {
    const { clock, lease } = make();
    expect(lease.take("a")).toBe(true);
    clock.now += LEASE_TTL_MS - 1;
    expect(lease.take("b")).toBe(false);
    expect(lease.keep("b")).toBe(false);
    expect(lease.keep("a")).toBe(true);
    clock.now += LEASE_TTL_MS - 1;
    expect(lease.take("b")).toBe(false);
  });

  it("goes to another tab's entry when taken over, lapsed or released", () => {
    const { clock, lease } = make();
    lease.take("a");
    expect(lease.take("b", true)).toBe(true);
    expect(lease.keep("a")).toBe(false);

    clock.now += LEASE_TTL_MS; // b closed uncleanly
    expect(lease.take("c")).toBe(true);

    lease.release("b"); // not b's: nothing
    expect(lease.take("d")).toBe(false);
    lease.release("c");
    expect(lease.take("d")).toBe(true);
  });

  it("lets a lapsed tab keep it, but not once another tab has taken it since", () => {
    const { clock, lease } = make();
    lease.take("b");
    clock.now += 10 * LEASE_TTL_MS; // b hidden, its timers slowed or frozen
    expect(lease.keep("b")).toBe(true);

    clock.now += 10 * LEASE_TTL_MS;
    lease.take("c"); // a new tab entered while b slept
    lease.release("c"); // and was closed
    expect(lease.keep("b")).toBe(false);
    expect(lease.isLast("b")).toBe(false);
  });

  it("goes to the first tab to ask after a start", () => {
    const { lease } = make();
    expect(lease.keep("a")).toBe(true);
    expect(lease.keep("b")).toBe(false);
  });
});

describe("tabIdOf", () => {
  it.each([
    ["3f1c2b9e-1a2b-4c3d-8e9f-0123456789ab", true],
    ["", false],
    ["a".repeat(65), false],
    ["../x", false],
    [42, false],
  ])("%j → valid %s", (value, valid) => {
    expect(tabIdOf(value) !== null).toBe(valid);
  });
});
